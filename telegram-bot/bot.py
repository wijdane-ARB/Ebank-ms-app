"""Bot E-Bank: Telegram Bot API → explicit customer confirmation → private MCP."""
import asyncio
from dataclasses import dataclass
from copy import copy
from decimal import Decimal
import logging
import os
import re
import time
from uuid import uuid4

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
DELAYED = "La réponse n’a pas été reçue. Utilisez /status avant de recommencer la demande."
EXPIRED = "Cette confirmation a expiré ou a été annulée. Lancez /credit pour recommencer."
CANCELLED = "Conversation annulée. Aucune nouvelle demande n’a été envoyée."
GATEWAY_TIMEOUT = 12.0
DIALOGUE_TTL = 300
MAX_UPDATE_ATTEMPTS = 3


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
        data = {"chat_id": chat_id, "text": text}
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
        return result.get("status") == "LINKED"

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
    def __init__(self, telegram, credit, mcp, now=time.monotonic, ttl=DIALOGUE_TTL):
        self.telegram, self.credit, self.mcp, self.now, self.ttl = telegram, credit, mcp, now, ttl
        self.dialogues = {}

    async def handle(self, update):
        # If sending a reply fails after a state transition, restore the previous
        # live dialogue so retrying this same update keeps its original intent.
        # A committed credit is protected by the backend's idempotent grant.
        callback = update.get("callback_query")
        event = callback if isinstance(callback, dict) else update.get("message")
        actor = event.get("from") if isinstance(event, dict) else None
        msg = event.get("message") if isinstance(callback, dict) else event
        chat = msg.get("chat") if isinstance(msg, dict) else None
        identity = verified_user(actor, chat)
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

    async def command(self, who, command, argument):
        if command == "/help":
            return await self.telegram.send(who, HELP)
        if command == "/cancel":
            removed = self.dialogues.pop(who, None)
            return await self.telegram.send(who, CANCELLED if removed else "Aucune conversation en cours.")
        if command == "/start":
            self.dialogues.pop(who, None)
            if not argument:
                return await self.telegram.send(who, HELP)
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
                return await self.telegram.send(who, LINK_REQUIRED)
            if command == "/credit":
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
            return await self.telegram.send(who, {403: LINK_REQUIRED, 404: "Demande introuvable."}.get(e.status, UNAVAILABLE))

    async def message(self, who, text):
        dialogue = self.dialogues.get(who)
        if not dialogue:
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

    async def callback(self, who, data):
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
            return await self.telegram.send(who, {403: LINK_REQUIRED, 409: DELAYED, 410: EXPIRED}.get(e.status, DELAYED))
        # Deliver outside the business-operation exception handler: a failed
        # reply must propagate to the bounded update retry, which restores the
        # dialogue and reuses the same idempotent grant.
        self.dialogues.pop(who, None)
        return await self.telegram.send(who, "Demande enregistrée.\n" + line)


async def process_updates(bot, updates, offset, *, sleep=asyncio.sleep):
    """Handle each update before advancing the next getUpdates offset.

    Retry a failed update in order with bounded backoff; a poison update is
    explicitly abandoned after the retry budget so it cannot stall the queue.
    Never log update contents, identities, tokens or transient exception text.
    """
    valid = [u for u in updates if isinstance(u, dict)
             and type(u.get("update_id")) is int and u["update_id"] >= 0] if isinstance(updates, list) else []
    for update in sorted(valid, key=lambda u: u["update_id"]):
        if update["update_id"] < offset:
            continue
        for attempt in range(MAX_UPDATE_ATTEMPTS):
            try:
                await bot.handle(update)
                break
            except Exception:
                if attempt + 1 == MAX_UPDATE_ATTEMPTS:
                    LOG.error("Telegram update abandoned after bounded retries; no sensitive details logged.")
                else:
                    LOG.warning("Telegram update failed; retrying before advancing offset.")
                    await sleep(2 ** attempt)
        offset = update["update_id"] + 1
    return offset


async def main():
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    key = os.getenv("EBANK_BOT_KEY", "")
    secret = os.getenv("MCP_BOT_SECRET", "")
    if not token:
        print("Telegram inactif : TELEGRAM_BOT_TOKEN non configuré.")
        await asyncio.Event().wait()
    if not TOKEN_FORMAT.fullmatch(token) or min(len(key), len(secret)) < 24:
        raise SystemExit("Configuration Telegram invalide. Vérifiez les variables locales sans publier leurs valeurs.")
    async with httpx.AsyncClient(trust_env=False) as polling_client, httpx.AsyncClient(
            trust_env=False, headers={"Authorization": f"Bearer {secret}"}) as protocol_client:
        telegram = TelegramApi(polling_client, token)
        credit = PrivateCredit(polling_client, os.getenv("CREDIT_BASE_URL", "http://credit-service:8058"), key)
        mcp = CreditMcp(protocol_client, os.getenv("MCP_URL", "http://mcp-server:8062/mcp"))
        bot = Bot(telegram, credit, mcp)
        offset = 0
        failures = 0
        while True:
            try:
                updates = await telegram.updates(offset)
                failures = 0
            except ServiceError:
                failures += 1
                LOG.warning("Bot API indisponible ; attente avant nouvelle lecture.")
                await asyncio.sleep(min(2 ** min(failures, 5), 30))
                continue
            offset = await process_updates(bot, updates, offset)


if __name__ == "__main__":
    asyncio.run(main())
