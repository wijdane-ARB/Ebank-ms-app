"""Bot E-Bank: Telegram Bot API → explicit customer confirmation → private MCP."""
import asyncio
from dataclasses import dataclass
from copy import copy
from collections import OrderedDict, deque
from decimal import Decimal
from datetime import datetime
import logging
import os
import re
import time
from uuid import UUID, uuid4

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

LOG = logging.getLogger("ebank.bot")
# Telegram credentials are part of upstream request paths; never log HTTP URLs.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
TOKEN_FORMAT = re.compile(r"^[0-9]{5,15}:[A-Za-z0-9_-]{20,100}$")
LINK_FORMAT = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
REF_FORMAT = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
AMOUNT_FORMAT = re.compile(r"^(?:0|[1-9][0-9]{0,11})(?:[.,][0-9]{1,2})?$")
DISPLAY_STATUS = {"PENDING": "En attente", "ACCEPTED": "Acceptée", "REJECTED": "Refusée"}
HELP = (
    "Bienvenue dans E-Bank.\n"
    "Associez d’abord votre compte depuis « Telegram » dans E-Bank.\n"
    "/credit : déposer une demande de crédit\n"
    "/status : consulter vos dernières demandes\n"
    "/status RÉFÉRENCE : consulter une demande\n"
    "/cancel : annuler la conversation en cours\n"
    "/help : revoir ces commandes"
)
LINK_REQUIRED = "Votre compte Telegram n’est pas associé. Connectez-vous à E-Bank, rubrique Telegram."
UNAVAILABLE = "Service indisponible pour le moment. Réessayez plus tard."
ACCESS_ERROR = ("Impossible de vérifier l'autorisation du service. "
                "Ne recréez pas votre association Telegram ; réessayez plus tard.")
LINKED_HELP = ("Votre compte Telegram est déjà associé. "
               "Utilisez /credit, /status ou votre assistant IA. "
               "Aucune nouvelle association nécessaire.")
DELAYED = "La réponse n’a pas été reçue. Utilisez /status avant de recommencer la demande."
EXPIRED = "Cette confirmation a expiré ou a été annulée. Lancez /credit pour recommencer."
CANCELLED = "Conversation annulée. Aucune nouvelle demande n’a été envoyée."
GATEWAY_TIMEOUT = 12.0
DIALOGUE_TTL = 300
MAX_UPDATE_ATTEMPTS = 3
# Keep one polling loop. At most a Telegram batch of unacknowledged updates
# and sixteen independent user workers may be in memory at any time.
MAX_PENDING_UPDATES = 100
MAX_CONCURRENT_USERS = 16
DUPLICATE_POLL_INTERVAL = 1.0
# Inference capacity fails fast before using every user worker. Confirmation
# and cancellation have their own independent, smaller request budget.
MAX_AI_CHAT_REQUESTS = 4
MAX_AI_ACTION_REQUESTS = 4
AI_TTL = 300
AI_TIMEOUT = 90.0
AI_REPLY_LIMIT = 3500
MAX_AI_SESSIONS = 512
AI_HELP = "\nVous pouvez aussi poser vos questions sur vos cr\u00e9dits en langage naturel."
AI_UNAVAILABLE = ("L'assistant IA est indisponible. Utilisez /credit pour une demande classique "
                  "ou /status pour consulter vos demandes.")
AI_CONFIRM_UNKNOWN = ("La confirmation n'a pas pu \u00eatre vérifiée. "
                      "Utilisez /status avant de recommencer.")
AI_CANCEL_LOCAL = ("Conversation IA annulée localement. Aucun envoi n'a été déclenché "
                   "par cette annulation. Consultez /status en cas de doute.")


class ServiceError(Exception):
    def __init__(self, status=503):
        super().__init__("Service inaccessible")
        self.status = status


class TelegramApi:
    def __init__(self, client, token):
        self.client = client
        self.base = f"https://api.telegram.org/bot{token}/"

    async def request(self, method, payload, timeout=GATEWAY_TIMEOUT):
        try:
            response = await self.client.post(self.base + method, json=payload, timeout=timeout)
            response.raise_for_status()
            body = response.json()
            if body.get("ok") is True:
                return body.get("result")
        except (httpx.HTTPError, ValueError, TypeError, AttributeError):
            pass
        raise ServiceError()

    async def send(self, chat_id, text, keyboard=None):
        # Prevent model-suggested links from triggering third-party preview fetches.
        data = {"chat_id": chat_id, "text": text,
                "link_preview_options": {"is_disabled": True}}
        if keyboard:
            data["reply_markup"] = {"inline_keyboard": keyboard}
        await self.request("sendMessage", data)

    async def callback_ack(self, callback_id):
        try:
            await self.request("answerCallbackQuery", {"callback_query_id": callback_id})
        except ServiceError:
            # Callback acknowledgment is best effort; the authenticated update is already received.
            LOG.warning("Impossible d’acquitter un événement Telegram.")

    async def updates(self, offset):
        return await self.request("getUpdates", {"offset": offset, "timeout": 25,
            "allowed_updates": ["message", "callback_query"]}, timeout=35.0)


class PrivateCredit:
    def __init__(self, client, url, secret):
        self.client, self.url = client, url.rstrip("/")
        self.headers = {"X-Ebank-Service-Key": secret}

    async def call(self, method, route, **kwargs):
        try:
            result = await self.client.request(method, self.url + route,
                                               headers=self.headers, timeout=8.0, **kwargs)
        except httpx.HTTPError:
            raise ServiceError() from None
        if not result.is_success:
            raise ServiceError(result.status_code)
        try:
            body = result.json()
        except ValueError:
            raise ServiceError() from None
        if not isinstance(body, dict):
            raise ServiceError()
        return body

    async def redeem(self, token, telegram_id):
        return await self.call("POST", "/internal/telegram/link/redeem",
            json={"token": token, "telegramUserId": telegram_id})

    async def linked(self, telegram_id):
        result = await self.call("GET", f"/internal/telegram/link/{telegram_id}")
        status = result.get("status")
        if status not in ("LINKED", "UNLINKED", "PENDING"):
            raise ServiceError()
        return status == "LINKED"

    async def grant(self, telegram_id, dialogue):
        return await self.call("POST", "/internal/telegram/grants",
            json={"telegramUserId": telegram_id, "amount": dialogue.amount, "intentId": dialogue.intent,
                  "durationMonths": dialogue.months})


class CreditMcp:
    def __init__(self, client, endpoint):
        self.client, self.endpoint = client, endpoint

    async def call(self, name, arguments):
        try:
            async with asyncio.timeout(GATEWAY_TIMEOUT):
                async with streamable_http_client(self.endpoint, http_client=self.client) as (rx, tx, _):
                    async with ClientSession(rx, tx) as session:
                        await session.initialize()
                        discovered = await session.list_tools()
                        result = None
                        if name in {tool.name for tool in discovered.tools}:
                            result = await session.call_tool(name, arguments)
        except Exception:
            # ExceptionGroup may contain protocol details. Never surface or log them.
            raise ServiceError() from None
        if result is None or result.isError or not isinstance(result.structuredContent, dict):
            raise ServiceError()
        if result.structuredContent.get("ok") is not True:
            raise ServiceError({"forbidden":403, "not_found":404, "conflict":409,
                                "expired":410}.get(result.structuredContent.get("code"), 503))
        return result.structuredContent.get("data")


def canonical_uuid(value):
    if not isinstance(value, str) or len(value) != 36:
        return False
    try:
        return str(UUID(value)) == value
    except (ValueError, AttributeError):
        return False


def valid_agent_url(value):
    """Only the Compose service or local dev host can receive the internal key."""
    try:
        url = httpx.URL(value)
        return (url.scheme in ("http", "https") and
                url.host in ("ai-agent-service", "localhost", "127.0.0.1", "::1") and
                not url.username and not url.password and not url.query and
                not url.fragment and url.path in ("", "/"))
    except (httpx.InvalidURL, TypeError):
        return False


class AiAgent:
    """Private Spring AI transport. No agent credentials in Telegram or prompts."""

    def __init__(self, client, url, key):
        if not valid_agent_url(url) or not isinstance(key, str) or len(key) < 32:
            raise ValueError("Configuration IA invalide")
        self.client, self.url = client, url.rstrip("/")
        self.headers = {"X-Ebank-AI-Bot-Key": key}
        self.chat_slots = asyncio.BoundedSemaphore(MAX_AI_CHAT_REQUESTS)
        self.action_slots = asyncio.BoundedSemaphore(MAX_AI_ACTION_REQUESTS)

    async def call(self, action, telegram_id, session_id, **payload):
        if action not in ("chat", "confirm", "cancel") or not canonical_uuid(session_id):
            raise ServiceError(400)
        if type(telegram_id) is not int or not 0 < telegram_id < 2**52:
            raise ServiceError(400)
        if action == "chat":
            if (set(payload) != {"message"} or not isinstance(payload["message"], str)
                    or not 1 <= len(payload["message"]) <= 250):
                raise ServiceError(400)
        elif set(payload) != {"operationId"} or not canonical_uuid(payload["operationId"]):
            raise ServiceError(400)
        # No unbounded AI wait queue: when capacity is occupied, free the
        # user's worker promptly so the next legacy command can proceed.
        slots = self.chat_slots if action == "chat" else self.action_slots
        if slots.locked():
            raise ServiceError(503)
        try:
            async with slots:
                async with asyncio.timeout(AI_TIMEOUT):
                    result = await self.client.post(
                        self.url + "/internal/ai/telegram/" + action,
                        headers=self.headers, timeout=AI_TIMEOUT, follow_redirects=False,
                        json={"telegramUserId": telegram_id, "sessionId": session_id, **payload})
        except (httpx.HTTPError, TimeoutError):
            raise ServiceError() from None
        if not result.is_success:
            raise ServiceError(result.status_code)
        try:
            body = result.json()
        except ValueError:
            raise ServiceError() from None
        if not isinstance(body, dict):
            raise ServiceError()
        return body


@dataclass
class AiPending:
    operation_id: str
    amount: str
    months: int
    challenge: str
    expires_at: float


@dataclass
class AiDialogue:
    session_id: str
    expires_at: float
    pending: AiPending | None = None


@dataclass
class Dialogue:
    intent: str
    expires_at: float
    phase: str = "amount"
    amount: str = ""
    months: int = 0


def verified_user(actor, chat):
    if not isinstance(actor, dict) or not isinstance(chat, dict) or chat.get("type") != "private":
        return None
    telegram_user_id = actor.get("id")
    if (type(telegram_user_id) is not int or not 0 < telegram_user_id < 2**52 or
            actor.get("is_bot") is not False or telegram_user_id != chat.get("id")):
        return None
    return telegram_user_id


def update_identity(update):
    """Scheduler identity is the same verified private sender as bot routing."""
    if not isinstance(update, dict):
        return None
    callback = update.get("callback_query")
    event = callback if isinstance(callback, dict) else update.get("message")
    actor = event.get("from") if isinstance(event, dict) else None
    msg = event.get("message") if isinstance(callback, dict) else event
    chat = msg.get("chat") if isinstance(msg, dict) else None
    return verified_user(actor, chat)


def format_credit(item):
    if not isinstance(item, dict) or not isinstance(item.get("reference"), str):
        return None
    ref = item["reference"]
    if not REF_FORMAT.fullmatch(ref):
        return None
    status = DISPLAY_STATUS.get(item.get("status"), "Statut inconnu")
    amount = str(item.get("amount", ""))
    if not AMOUNT_FORMAT.fullmatch(amount):
        return f"{ref} · {status}"
    return f"{ref} · {status} · {amount.replace('.', ',')} MAD"


class Bot:
    def __init__(self, telegram, credit, mcp, now=time.monotonic, ttl=DIALOGUE_TTL,
                 *, agent=None, wall_now=time.time):
        self.telegram, self.credit, self.mcp, self.now, self.ttl = telegram, credit, mcp, now, ttl
        self.dialogues = {}
        self.agent, self.wall_now = agent, wall_now
        self.ai_dialogues = {}

    async def handle(self, update):
        # If sending a reply fails after a state transition, restore the previous
        # live dialogue so retrying this same update keeps its original intent.
        # A committed credit is protected by the backend's idempotent grant.
        identity = update_identity(update)
        prior = self.dialogues.get(identity) if identity is not None else None
        previous = copy(prior) if prior and prior.expires_at > self.now() else None
        try:
            await self._handle(update)
        except Exception:
            if identity is not None:
                if previous is None:
                    self.dialogues.pop(identity, None)
                else:
                    self.dialogues[identity] = previous
            raise

    async def _handle(self, update):
        # Opportunistically remove abandoned conversations; no personal data is persisted in the bot.
        now = self.now()
        for identity, dialogue in list(self.dialogues.items()):
            if dialogue.expires_at <= now:
                self.dialogues.pop(identity, None)
        for identity, dialogue in list(self.ai_dialogues.items()):
            if (dialogue.expires_at <= now or
                    (dialogue.pending is not None and dialogue.pending.expires_at <= now)):
                self.ai_dialogues.pop(identity, None)
        callback = update.get("callback_query")
        if isinstance(callback, dict):
            message = callback.get("message")
            chat = message.get("chat") if isinstance(message, dict) else None
            identity = verified_user(callback.get("from"), chat)
            if identity:
                callback_id = callback.get("id")
                if isinstance(callback_id, str):
                    await self.telegram.callback_ack(callback_id)
                await self.callback(identity, callback.get("data", ""))
            return
        message = update.get("message")
        if not isinstance(message, dict):
            return
        identity = verified_user(message.get("from"), message.get("chat"))
        text = message.get("text")
        if not identity or not isinstance(text, str):
            return
        text = text.strip()
        if not text or len(text) > 250:
            return
        if text.startswith("/"):
            cmd, _, arg = text.partition(" ")
            await self.command(identity, cmd.split("@", 1)[0], arg.strip())
        else:
            await self.message(identity, text)

    async def access_error(self, who, stage):
        # Authorization failure is not evidence of a missing association.
        LOG.warning("Telegram service authorization rejected, stage=%s", stage)
        try:
            if not await self.credit.linked(who):
                self.dialogues.pop(who, None)
                self.ai_dialogues.pop(who, None)
                return LINK_REQUIRED
        except ServiceError:
            return ACCESS_ERROR
        return ACCESS_ERROR

    async def command(self, who, command, argument):
        if command == "/help":
            return await self.telegram.send(who, HELP + (AI_HELP if self.agent else ""))
        if command == "/cancel":
            removed = self.dialogues.pop(who, None)
            ai = self.ai_dialogues.pop(who, None)
            if ai is not None:
                return await self.cancel_ai(who, ai)
            return await self.telegram.send(who, CANCELLED if removed else "Aucune conversation en cours.")
        if command == "/start":
            # Telegram may resend /start when an already linked user reopens
            # the bot. Do not discard a live draft or invite another linking.
            try:
                if await self.credit.linked(who):
                    LOG.info("Telegram start: existing association retained")
                    return await self.telegram.send(who, LINKED_HELP)
            except ServiceError:
                return await self.telegram.send(who, ACCESS_ERROR)
            self.dialogues.pop(who, None)
            self.ai_dialogues.pop(who, None)
            if not argument:
                return await self.telegram.send(who, HELP + (AI_HELP if self.agent else ""))
            if not LINK_FORMAT.fullmatch(argument):
                return await self.telegram.send(who, "Lien invalide. Régénérez-le depuis E-Bank.")
            try:
                result = await self.credit.redeem(argument, who)
                code = result.get("code")
                if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9-]{4,32}", code):
                    raise ServiceError()
                await self.telegram.send(who, "Code de confirmation : " + code +
                    "\nSaisissez-le uniquement dans votre session E-Bank déjà ouverte. Ne le partagez pas.")
            except ServiceError as e:
                await self.telegram.send(who, "Lien expiré, déjà utilisé ou invalide. Régénérez-le depuis E-Bank."
                                         if e.status in (400, 403, 404, 409, 410) else UNAVAILABLE)
            return
        if command not in ("/credit", "/status"):
            return await self.telegram.send(who, "Commande inconnue. Tapez /help.")
        try:
            if not await self.credit.linked(who):
                self.dialogues.pop(who, None)
                self.ai_dialogues.pop(who, None)
                return await self.telegram.send(who, LINK_REQUIRED)
            if command == "/credit":
                self.ai_dialogues.pop(who, None)
                self.dialogues[who] = Dialogue(uuid4().hex, self.now() + self.ttl)
                return await self.telegram.send(who, "Quel montant souhaitez-vous emprunter, en MAD ? Exemple : 15000,00.")
            if argument:
                if not REF_FORMAT.fullmatch(argument):
                    return await self.telegram.send(who, "Référence invalide. Utilisez /status pour afficher vos références.")
                result = await self.mcp.call("get_credit_request_status", {
                    "reference": argument, "telegramUserId": who})
                return await self.telegram.send(who, format_credit(result) or "Demande introuvable.")
            result = await self.mcp.call("list_my_credit_requests", {"telegramUserId": who})
            lines = [line for item in (result[:10] if isinstance(result, list) else [])
                     if (line := format_credit(item))]
            return await self.telegram.send(who, "Vos dernières demandes :\n" + "\n".join(lines)
                                            if lines else "Aucune demande à afficher.")
        except ServiceError as e:
            if e.status in (401, 403):
                return await self.telegram.send(who, await self.access_error(who, "legacy_command"))
            return await self.telegram.send(who, "Demande introuvable." if e.status == 404 else UNAVAILABLE)

    async def message(self, who, text):
        dialogue = self.dialogues.get(who)
        if not dialogue:
            if self.agent is not None:
                return await self.ai_message(who, text)
            return await self.telegram.send(who, "Aucune conversation en cours. Tapez /credit ou /help.")
        if dialogue.phase == "amount":
            if not AMOUNT_FORMAT.fullmatch(text) or Decimal(text.replace(",", ".")) < Decimal("0.01"):
                return await self.telegram.send(who, "Saisissez un montant positif avec au plus deux décimales.")
            dialogue.amount = format(Decimal(text.replace(",", ".")), ".2f")
            dialogue.phase = "duration"
            return await self.telegram.send(who, "Quelle durée en mois ? Entrez un entier de 1 à 600.")
        if dialogue.phase == "duration":
            if not re.fullmatch(r"[1-9][0-9]{0,2}", text) or int(text) > 600:
                return await self.telegram.send(who, "Saisissez une durée entière de 1 à 600 mois.")
            dialogue.months = int(text)
            dialogue.phase = "confirm"
            keyboard = [[{"text": "Confirmer", "callback_data": f"c:{dialogue.intent}"},
                         {"text": "Annuler", "callback_data": f"x:{dialogue.intent}"}]]
            return await self.telegram.send(who,
                f"Récapitulatif : {dialogue.amount.replace('.', ',')} MAD sur {dialogue.months} mois.\n"
                "Confirmez l’envoi ou annulez. Aucun crédit n’a été demandé à ce stade.", keyboard)
        if dialogue.phase == "confirm":
            return await self.telegram.send(who, "Utilisez le bouton Confirmer ou Annuler du récapitulatif.")

    def _ai_response(self, dialogue, body, *, allow_pending):
        if not isinstance(body, dict) or body.get("sessionId") != dialogue.session_id:
            raise ServiceError()
        reply = body.get("reply")
        if not isinstance(reply, str) or not reply.strip() or len(reply) > AI_REPLY_LIMIT:
            raise ServiceError()
        try:
            if len(reply.encode("utf-16-le")) // 2 > AI_REPLY_LIMIT:
                raise ServiceError()
        except UnicodeError:
            raise ServiceError() from None
        raw = body.get("pending")
        if raw is None:
            dialogue.pending = None
            return reply
        if not allow_pending or not isinstance(raw, dict):
            raise ServiceError()
        operation, amount = raw.get("operationId"), raw.get("amount")
        months, expires = raw.get("durationMonths"), raw.get("expiresAt")
        if (not canonical_uuid(operation) or not isinstance(amount, str) or
                not AMOUNT_FORMAT.fullmatch(amount) or Decimal(amount.replace(",", ".")) <= 0 or
                type(months) is not int or not 1 <= months <= 600 or
                not isinstance(expires, str) or len(expires) > 45):
            raise ServiceError()
        try:
            expiry = datetime.fromisoformat(expires.replace("Z", "+00:00"))
            if expiry.utcoffset() is None:
                raise ValueError()
            remaining = expiry.timestamp() - self.wall_now()
        except (ValueError, TypeError, OverflowError, OSError):
            raise ServiceError() from None
        if remaining <= 0:
            raise ServiceError(410)
        now = self.now()
        dialogue.pending = AiPending(operation, amount, months, uuid4().hex,
                                     min(dialogue.expires_at, now + AI_TTL, now + remaining))
        if dialogue.pending.expires_at <= now:
            dialogue.pending = None
            raise ServiceError(410)
        return reply

    async def send_ai_pending(self, who, pending):
        # The displayed amount/duration come from the server's structured draft,
        # never from a model statement. The button maps to this exact local draft.
        if pending.expires_at <= self.now():
            self.ai_dialogues.pop(who, None)
            return await self.telegram.send(who, EXPIRED)
        summary = (f"Récapitulatif : {pending.amount.replace('.', ',')} MAD "
                   f"sur {pending.months} mois.\n"
                   "Aucune demande envoyée. Confirmez ou annulez avec le bouton.")
        # Do not let free-form agent prose supersede the exact structured summary.
        keyboard = [[{"text": "Confirmer", "callback_data": f"ac:{pending.challenge}"},
                     {"text": "Annuler", "callback_data": f"ax:{pending.challenge}"}]]
        await self.telegram.send(who, summary, keyboard)

    async def ai_message(self, who, text):
        dialogue = self.ai_dialogues.get(who)
        try:
            if not await self.credit.linked(who):
                self.ai_dialogues.pop(who, None)
                return await self.telegram.send(who, LINK_REQUIRED)
            now = self.now()
            if dialogue and (dialogue.expires_at <= now or
                    (dialogue.pending and dialogue.pending.expires_at <= now)):
                self.ai_dialogues.pop(who, None)
                dialogue = None
            if dialogue and dialogue.pending:
                # No natural-language confirmation can call /confirm; even "oui"
                # just redisplays the exact summary with the same two buttons.
                if text.casefold().strip() in {"annule", "annuler", "annule cette demande", "cancel"}:
                    self.ai_dialogues.pop(who, None)
                    return await self.cancel_ai(who, dialogue)
                return await self.send_ai_pending(who, dialogue.pending)
            if dialogue is None:
                if len(self.ai_dialogues) >= MAX_AI_SESSIONS:
                    return await self.telegram.send(who, AI_UNAVAILABLE)
                dialogue = AiDialogue(str(uuid4()), now + AI_TTL)
                self.ai_dialogues[who] = dialogue
            body = await self.agent.call("chat", who, dialogue.session_id, message=text)
            LOG.info("Telegram AI chat: agent response received")
            # Session idle timeout applies on completed requests.
            dialogue.expires_at = self.now() + AI_TTL
            reply = self._ai_response(dialogue, body, allow_pending=True)
        except ServiceError as e:
            if e.status in (401, 403):
                # Never claim an account was unlinked unless the authoritative
                # association endpoint confirms it. Retain a non-pending session.
                return await self.telegram.send(who, await self.access_error(who, "ai_chat"))
            self.ai_dialogues.pop(who, None)
            return await self.telegram.send(who, EXPIRED if e.status == 410 else AI_UNAVAILABLE)
        if dialogue.pending:
            return await self.send_ai_pending(who, dialogue.pending)
        return await self.telegram.send(who, reply)

    async def cancel_ai(self, who, dialogue):
        pending = dialogue.pending
        if pending is None:
            return await self.telegram.send(who, CANCELLED)
        # Caller already discarded local state. Failure cannot leave a usable
        # confirmation button; the server-side draft is also time limited.
        try:
            if self.agent is not None and pending.expires_at > self.now() and await self.credit.linked(who):
                result = await self.agent.call("cancel", who, dialogue.session_id,
                                               operationId=pending.operation_id)
                self._ai_response(dialogue, result, allow_pending=False)
            else:
                return await self.telegram.send(who, AI_CANCEL_LOCAL)
        except ServiceError:
            return await self.telegram.send(who, AI_CANCEL_LOCAL)
        return await self.telegram.send(who, CANCELLED)

    async def ai_callback(self, who, data):
        dialogue = self.ai_dialogues.get(who)
        pending = dialogue.pending if dialogue else None
        if (self.agent is None or not pending or
                min(pending.expires_at, dialogue.expires_at) <= self.now() or
                data not in (f"ac:{pending.challenge}", f"ax:{pending.challenge}")):
            return await self.telegram.send(who, EXPIRED)
        # Consume the local confirmation challenge before asynchronous I/O.
        # Even an interrupted response may have committed: do not retry it.
        self.ai_dialogues.pop(who, None)
        if data.startswith("ax:"):
            return await self.cancel_ai(who, dialogue)
        try:
            if not await self.credit.linked(who):
                return await self.telegram.send(who, LINK_REQUIRED)
            if pending.expires_at <= self.now():
                return await self.telegram.send(who, EXPIRED)
            body = await self.agent.call("confirm", who, dialogue.session_id,
                                         operationId=pending.operation_id)
            reply = self._ai_response(dialogue, body, allow_pending=False)
        except ServiceError as e:
            if e.status in (401, 403):
                msg = await self.access_error(who, "ai_confirm")
                return await self.telegram.send(who, msg if msg == LINK_REQUIRED
                    else AI_CONFIRM_UNKNOWN + " " + ACCESS_ERROR)
            return await self.telegram.send(who, EXPIRED if e.status == 410 else AI_CONFIRM_UNKNOWN)
        # No cached private credit response and no repeated confirmation on retry.
        return await self.telegram.send(who, reply)

    async def callback(self, who, data):
        if isinstance(data, str) and data.startswith(("ac:", "ax:")):
            return await self.ai_callback(who, data)
        active = self.dialogues.get(who)
        if active and active.expires_at <= self.now():
            self.dialogues.pop(who, None)
            return await self.telegram.send(who, EXPIRED)
        if not isinstance(data, str) or not active or active.phase != "confirm" or data not in (
                f"c:{active.intent}", f"x:{active.intent}"):
            return await self.telegram.send(who, EXPIRED)
        if data.startswith("x:"):
            self.dialogues.pop(who, None)
            return await self.telegram.send(who, CANCELLED)
        # Set state before awaiting I/O so replayed callbacks cannot issue a second grant.
        active.phase = "sending"
        try:
            result = await self.credit.grant(who, active)
            grant = result.get("grant")
            if not isinstance(grant, str):
                raise ServiceError()
            result = await self.mcp.call("submit_credit_request", {"grant": grant})
            line = format_credit(result)
            if not line:
                raise ServiceError()
        except ServiceError as e:
            if e.status in (403, 409, 410):
                self.dialogues.pop(who, None)
            else:
                # An interrupted response may still have committed on the backend. A retry
                # on the same callback carries the same idempotency key, not a new request.
                active.phase = "confirm"
            if e.status in (401, 403):
                return await self.telegram.send(who, await self.access_error(who, "legacy_confirm"))
            return await self.telegram.send(who, EXPIRED if e.status == 410 else DELAYED)
        # Deliver outside the business-operation exception handler: a failed
        # reply must propagate to the bounded update retry, which restores the
        # dialogue and reuses the same idempotent grant.
        self.dialogues.pop(who, None)
        return await self.telegram.send(who, "Demande enregistrée.\n" + line)


def ordered_updates(updates):
    if not isinstance(updates, list):
        return []
    return sorted((u for u in updates if isinstance(u, dict)
                   and type(u.get("update_id")) is int and u["update_id"] >= 0),
                  key=lambda u: u["update_id"])


async def process_one_update(bot, update, *, sleep=asyncio.sleep):
    """Finish (or abandon after bounded retries) without logging payload data."""
    for attempt in range(MAX_UPDATE_ATTEMPTS):
        try:
            await bot.handle(update)
            return
        except Exception:
            if attempt + 1 == MAX_UPDATE_ATTEMPTS:
                LOG.error("Telegram update abandoned after bounded retries; no sensitive details logged.")
            else:
                LOG.warning("Telegram update failed; retrying before advancing offset.")
                await sleep(2 ** attempt)


async def process_updates(bot, updates, offset, *, sleep=asyncio.sleep):
    """Sequential helper retained for the original delivery regression tests."""
    for update in ordered_updates(updates):
        if update["update_id"] < offset:
            continue
        await process_one_update(bot, update, sleep=sleep)
        offset = update["update_id"] + 1
    return offset


class UpdateDispatcher:
    """Bounded per-user FIFO dispatcher, completion-based Telegram acknowledgement.

    The poller continues receiving while workers execute distinct users' updates.
    Until all lower accepted IDs finish, getUpdates keeps the earliest unconfirmed
    ID. Repeated deliveries are deduplicated in memory; no offset acknowledges an
    unfinished update. Capacity is bounded by the Telegram batch size. When the
    window fills behind a slow oldest update, we wait for completion deliberately
    instead of prematurely acknowledging work that would disappear on a crash.
    """

    def __init__(self, bot, *, offset=0, max_pending=MAX_PENDING_UPDATES,
                 max_workers=MAX_CONCURRENT_USERS, sleep=asyncio.sleep):
        if (not isinstance(max_workers, int) or not isinstance(max_pending, int)
                or not 1 <= max_workers <= max_pending <= MAX_PENDING_UPDATES):
            raise ValueError("Invalid Telegram dispatcher capacity")
        self.bot = bot
        self.offset = offset
        self.max_pending, self.max_workers = max_pending, max_workers
        self.sleep = sleep
        self.pending = {}  # accepted update ID -> terminal handling completed
        self._queues = OrderedDict()  # verified user -> FIFO of that user's updates
        self._active = {}  # verified user -> task, one worker per user
        self._progress = asyncio.Event()
        self._closed = False

    @property
    def full(self):
        return len(self.pending) >= self.max_pending

    @property
    def active_count(self):
        return len(self._active)

    def offer(self, updates):
        if self._closed:
            return 0
        admitted = 0
        for update in ordered_updates(updates):
            identifier = update["update_id"]
            if identifier < self.offset or identifier in self.pending:
                continue
            if self.full:
                break
            user = update_identity(update)
            self.pending[identifier] = False
            self._queues.setdefault(user, deque()).append(update)
            admitted += 1
        self._schedule()
        return admitted

    def _schedule(self):
        if self._closed:
            return
        while len(self._active) < self.max_workers:
            # None is the fast path for invalid/unsupported updates. Keep it
            # separate from every valid authenticated user's queue.
            ready = next(((user, queue) for user, queue in self._queues.items()
                          if user not in self._active and queue), None)
            if ready is None:
                break
            user, queue = ready
            update = queue.popleft()
            if not queue:
                del self._queues[user]
            self._active[user] = asyncio.create_task(self._run_one(user, update))

    async def _run_one(self, user, update):
        try:
            await process_one_update(self.bot, update, sleep=self.sleep)
            self.pending[update["update_id"]] = True
            self._advance()
        finally:
            self._active.pop(user, None)
            # Round-robin distinct users with waiting work; preserve FIFO within
            # each user's queue including retries, confirmation and cancellation.
            if user in self._queues:
                self._queues.move_to_end(user)
            self._progress.set()
            self._schedule()

    def _advance(self):
        while self.pending:
            first = min(self.pending)
            if not self.pending[first]:
                break
            self.pending.pop(first)
            self.offset = first + 1

    async def wait_for_capacity(self):
        while self.full and not self._closed:
            self._progress.clear()
            if self.full:
                await self._progress.wait()

    async def wait_idle(self):
        while self._active or self._queues:
            self._progress.clear()
            if self._active or self._queues:
                await self._progress.wait()

    async def close(self):
        # Never acknowledge queued or interrupted work during shutdown.
        self._closed = True
        tasks = list(self._active.values())
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._queues.clear()
        self._progress.set()


async def poll_updates(telegram, dispatcher, *, sleep=asyncio.sleep):
    failures = 0
    try:
        while True:
            await dispatcher.wait_for_capacity()
            try:
                updates = await telegram.updates(dispatcher.offset)
                failures = 0
            except ServiceError:
                failures += 1
                LOG.warning("Bot API indisponible ; attente avant nouvelle lecture.")
                await sleep(min(2 ** min(failures, 5), 30))
                continue
            admitted = dispatcher.offer(updates)
            if admitted == 0:
                # Telegram may return the oldest in-flight update immediately
                # until eligible for acknowledgement. Avoid busy polling.
                await sleep(DUPLICATE_POLL_INTERVAL)
    finally:
        await dispatcher.close()


async def main():
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    key = os.getenv("EBANK_BOT_KEY", "")
    secret = os.getenv("MCP_BOT_SECRET", "")
    if not token:
        print("Telegram inactif : TELEGRAM_BOT_TOKEN non configuré.")
        await asyncio.Event().wait()
    if not TOKEN_FORMAT.fullmatch(token) or min(len(key), len(secret)) < 24:
        raise SystemExit("Configuration Telegram invalide. Vérifiez les variables locales sans publier leurs valeurs.")
    # Isolate slow inference sockets from Telegram polling and classical
    # credit/MCP sockets; bounded worker slots further reserve legacy capacity.
    async with httpx.AsyncClient(trust_env=False) as polling_client, httpx.AsyncClient(
            trust_env=False, headers={"Authorization": f"Bearer {secret}"}) as protocol_client, httpx.AsyncClient(
            trust_env=False, limits=httpx.Limits(
                max_connections=MAX_AI_CHAT_REQUESTS + MAX_AI_ACTION_REQUESTS,
                max_keepalive_connections=MAX_AI_CHAT_REQUESTS + MAX_AI_ACTION_REQUESTS)) as ai_client:
        telegram = TelegramApi(polling_client, token)
        credit = PrivateCredit(polling_client, os.getenv("CREDIT_BASE_URL", "http://credit-service:8058"), key)
        mcp = CreditMcp(protocol_client, os.getenv("MCP_URL", "http://mcp-server:8062/mcp"))
        agent_key = os.getenv("EBANK_AI_BOT_KEY", "")
        agent_url = os.getenv("AI_AGENT_BASE_URL", "http://ai-agent-service:8065")
        ai_enabled = os.getenv("EBANK_AI_TELEGRAM_ENABLED", "true").strip().lower() == "true"
        agent = None
        if (ai_enabled and len(agent_key) >= 32 and
                agent_key not in (key, secret, token) and valid_agent_url(agent_url)):
            agent = AiAgent(ai_client, agent_url, agent_key)
        elif ai_enabled and agent_key:
            LOG.warning("Canal IA Telegram désactivé : configuration interne invalide.")
        bot = Bot(telegram, credit, mcp, agent=agent)
        await poll_updates(telegram, UpdateDispatcher(bot))


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s %(message)s")
    LOG.setLevel(logging.INFO)
    # Avoid SDK logging of private paths or transport details.
    logging.getLogger("mcp").setLevel(logging.WARNING)
    asyncio.run(main())
