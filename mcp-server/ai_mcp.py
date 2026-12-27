"""Isolated authenticated AI tools. The legacy Telegram MCP server is unchanged.

Never put user tokens, machine secrets, Telegram identities or confirmation
credentials in model-visible arguments/results. The stateless transport is
authenticated for each request; the user's identity belongs to that request.
"""
from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import re
import time
import uuid
from contextlib import AsyncExitStack, asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any

import httpx
import jwt
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, Field
from starlette.responses import JSONResponse

# Do not expose request/response payloads from private banking APIs via logs.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

Amount = Annotated[str, Field(min_length=1, max_length=15, pattern=r"^[0-9]{1,12}(\.[0-9]{1,2})?$")]
Months = Annotated[int, Field(ge=1, le=600, strict=True)]
Reference = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")]
Intent = Annotated[str, Field(min_length=12, max_length=96, pattern=r"^[A-Za-z0-9_-]+$")]
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
ROLES = frozenset({"CLIENT", "CONSEILLER", "ADMIN"})


class AiToolResult(BaseModel):
    ok: bool
    data: dict | list | None = None
    code: str | None = None


class Rejected(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def require(condition: bool, code: str = "bank_invalid_response") -> None:
    if not condition:
        raise Rejected(code)


@dataclass(frozen=True)
class RequestIdentity:
    role: str
    user_token: str | None = field(default=None, repr=False)
    telegram_id: int | None = field(default=None, repr=False)
    telegram_binding: str | None = field(default=None, repr=False)
    confirmed: bool = field(default=False, repr=False)


def _unique_secret(value: str) -> bool:
    return len(value) >= 32 and bool(re.fullmatch(r"[\x21-\x7e]+", value))


def _header(scope: dict, name: bytes) -> bytes | None:
    values = [value for key, value in scope.get("headers", []) if key.lower() == name]
    if len(values) > 1:
        raise Rejected("forbidden")
    return values[0] if values else None


async def _response_json(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    max_bytes: int = MAX_RESPONSE_BYTES,
    **kwargs: Any,
) -> Any:
    # No retries, redirects, or environment proxy. In particular do not retry POST.
    try:
        async with client.stream(method, url, follow_redirects=False, **kwargs) as response:
            if not 200 <= response.status_code < 300:
                raise Rejected({
                    400: "invalid_request", 401: "forbidden", 403: "forbidden",
                    404: "not_found", 409: "conflict", 410: "expired",
                    422: "invalid_request", 429: "rate_limited",
                }.get(response.status_code, "bank_unavailable"))
            content = bytearray()
            async for chunk in response.aiter_bytes(chunk_size=65536):
                content.extend(chunk)
                require(len(content) <= max_bytes, "bank_response_too_large")
        # Prevent silently rounding monetary values while parsing JSON.
        return json.loads(content, parse_float=Decimal)
    except httpx.HTTPError:
        raise Rejected("bank_unavailable") from None
    except (ValueError, UnicodeError):
        raise Rejected("bank_invalid_response") from None


class JwtVerifier:
    """Verify Keycloak-signed JWT against operator-configured JWKS (not token URLs)."""

    def __init__(self, issuer: str, jwks_url: str, transport=None):
        self.issuer = issuer
        self.jwks_url = jwks_url
        self.transport = transport
        self.keys: dict[str, Any] = {}
        self.expires = 0.0
        self.last_refresh = 0.0
        self.lock = asyncio.Lock()

    async def _key(self, kid: str):
        require(bool(self.issuer and self.jwks_url), "identity_unavailable")
        async with self.lock:
            now = time.monotonic()
            if now >= self.expires or kid not in self.keys:
                # A signed-agent transport can still carry attacker-supplied
                # JWTs before authentication. Bound unknown-kid refresh floods.
                require(now >= self.expires or now - self.last_refresh >= 5.0, "forbidden")
                self.last_refresh = now
                try:
                    async with asyncio.timeout(5.0):
                        async with httpx.AsyncClient(
                            timeout=5.0, trust_env=False, transport=self.transport,
                        ) as client:
                            response = await _response_json(
                                client, "GET", self.jwks_url, max_bytes=65536,
                            )
                    require(isinstance(response, dict))
                    keys = response.get("keys")
                    require(isinstance(keys, list) and len(keys) <= 64)
                    parsed = {}
                    for item in keys:
                        if (isinstance(item, dict) and item.get("kty") == "RSA"
                                and item.get("alg", "RS256") == "RS256"
                                and item.get("use", "sig") == "sig"
                                and isinstance(item.get("kid"), str)):
                            key_id = item["kid"]
                            require(key_id not in parsed)
                            parsed[key_id] = jwt.PyJWK.from_dict(item, algorithm="RS256").key
                    require(bool(parsed))
                    self.keys = parsed
                    self.expires = time.monotonic() + 300
                except (Rejected, jwt.PyJWTError, ValueError, TypeError, KeyError, TimeoutError):
                    raise Rejected("identity_unavailable") from None
            require(kid in self.keys, "forbidden")
            return self.keys[kid]

    async def verify(self, token: str) -> str:
        try:
            require(len(token) <= 16384 and bool(re.fullmatch(
                r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token)), "forbidden")
            untrusted = jwt.get_unverified_header(token)
            require(untrusted.get("alg") == "RS256", "forbidden")
            kid = untrusted.get("kid")
            require(isinstance(kid, str) and 0 < len(kid) <= 256, "forbidden")
            key = await self._key(kid)
            claims = jwt.decode(token, key, algorithms=["RS256"],
                                issuer=self.issuer, audience="ebank-api",
                                options={"require": ["exp", "iss", "aud", "sub", "typ"]},
                                leeway=5)
            require(claims["typ"] == "Bearer" and isinstance(claims["sub"], str)
                    and bool(claims["sub"].strip()), "forbidden")
            realm = claims.get("realm_access", {})
            roles = realm.get("roles", []) if isinstance(realm, dict) else []
            require(isinstance(roles, list), "forbidden")
            business_roles = set(r for r in roles if isinstance(r, str)) & ROLES
            # A mixed administrator/customer token could otherwise make /accounts
            # return all accounts. Never admit more than one business role.
            require(len(business_roles) == 1, "forbidden")
            return next(iter(business_roles))
        except (jwt.PyJWTError, ValueError, TypeError, KeyError):
            raise Rejected("forbidden") from None


def _decimal(value: Any) -> Decimal:
    try:
        require(not isinstance(value, (bool, float)))
        result = Decimal(str(value))
        require(result.is_finite() and abs(result) < Decimal("1000000000000000000"))
        require(result == result.quantize(Decimal("0.01")))
        return result
    except (InvalidOperation, TypeError, ValueError):
        raise Rejected("bank_invalid_response") from None


def _credit_amount(value: str, months: int) -> str:
    require(isinstance(value, str) and bool(re.fullmatch(r"[0-9]{1,12}(\.[0-9]{1,2})?", value))
            and type(months) is int and 1 <= months <= 600, "invalid_request")
    amount = Decimal(value)
    require(Decimal("0.01") <= amount <= Decimal("999999999999.99"), "invalid_request")
    return format(amount.quantize(Decimal("0.01")), "f")


def _text(value: Any, limit: int, nullable=False) -> str | None:
    if value is None and nullable:
        return None
    require(isinstance(value, str) and len(value) <= limit)
    return value


def _status(value: Any) -> str:
    require(value in ("PENDING", "ACCEPTED", "REJECTED"))
    return value


def _channel(value: Any) -> str:
    require(value in ("ANGULAR", "TELEGRAM"))
    return value


def _credit(data: Any) -> dict:
    require(isinstance(data, dict))
    reference = data.get("reference")
    require(isinstance(reference, str) and bool(re.fullmatch(r"[A-Za-z0-9_-]{1,64}", reference)))
    months = data.get("durationMonths")
    require(type(months) is int and 1 <= months <= 600)
    return {
        "reference": reference,
        "amount": format(_decimal(data.get("amount")), ".2f"),
        "durationMonths": months,
        "status": _status(data.get("status")),
        "channel": _channel(data.get("channel")),
        "submittedAt": _text(data.get("submittedAt"), 64, nullable=True),
        "decidedAt": _text(data.get("decidedAt"), 64, nullable=True),
        # User's own decision reason is untrusted data (not an instruction).
        "decisionReason": _text(data.get("decisionReason"), 1000, nullable=True),
    }


def _accounts(data: Any) -> list[dict]:
    require(isinstance(data, list))
    result = []
    for raw in data:
        require(isinstance(raw, dict))
        ident = raw.get("id")
        require(isinstance(ident, str) and 0 < len(ident) <= 128)
        kind = raw.get("type")
        require(kind in ("CURRENT", "SAVINGS"))
        # Mask account ID; it is not used by any mutation tool.
        result.append({"account": "..." + ident[-4:], "type": kind,
                       "balance": format(_decimal(raw.get("balance")), ".2f"), "currency": "MAD"})
    return result


def _counts(data: Any) -> dict:
    require(isinstance(data, dict))
    result = {}
    for key in ("pending", "accepted", "rejected"):
        value = data.get(key)
        require(type(value) is int and value >= 0)
        result[key] = value
    result["total"] = sum(result.values())
    return result


async def _deny(scope, receive, send, status: int = 401):
    await JSONResponse({"error": "unauthorized" if status == 401 else "unavailable"},
                       status_code=status,
                       headers={"WWW-Authenticate": "Bearer"} if status == 401 else {})(scope, receive, send)


def create_ai_app(*, ai_secret=None, confirmation_secret=None, bot_secret=None,
                  credit_key=None, telegram_key=None, credit_url=None, account_url=None,
                  customer_url=None, notification_url=None, issuer=None,
                  jwks_url=None, transport=None):
    """Private MCP endpoint. Tests may inject a local MockTransport only."""
    def config(value, env, default=""):
        return value if value is not None else os.getenv(env, default)

    ai_secret = config(ai_secret, "MCP_AI_SECRET")
    confirmation_secret = config(confirmation_secret, "MCP_AI_CONFIRM_SECRET")
    bot_secret = config(bot_secret, "MCP_BOT_SECRET")
    credit_key = config(credit_key, "EBANK_MCP_KEY")
    telegram_key = config(telegram_key, "EBANK_AI_TELEGRAM_KEY")
    credit_url = config(credit_url, "CREDIT_BASE_URL", "http://credit-service:8058")
    account_url = config(account_url, "EBANK_ACCOUNT_BASE_URL", "http://ebank-service:8057")
    customer_url = config(customer_url, "EBANK_CUSTOMER_BASE_URL", "http://customer:8056")
    notification_url = config(notification_url, "EBANK_NOTIFICATION_BASE_URL", "http://notification-service:8059")
    issuer = config(issuer, "EBANK_ISSUER")
    jwks_url = config(jwks_url, "EBANK_JWKS")
    configured = (
        _unique_secret(ai_secret) and _unique_secret(confirmation_secret)
        and ai_secret != confirmation_secret
        and all(s not in (bot_secret, credit_key, telegram_key) for s in (ai_secret, confirmation_secret))
        and bool(issuer and jwks_url)
    )
    telegram_configured = (
        configured and _unique_secret(credit_key) and _unique_secret(telegram_key)
        and telegram_key not in (credit_key, bot_secret)
    )
    verifier = JwtVerifier(issuer, jwks_url, transport)
    request_identity: ContextVar[RequestIdentity | None] = ContextVar("request_identity", default=None)
    allowed_hosts = os.environ.get(
        "MCP_ALLOWED_HOSTS", "mcp-server:*,localhost:*,127.0.0.1:*,mcp-server,localhost,127.0.0.1"
    ).split(",")
    server = FastMCP(
        "E-Bank Assistant", stateless_http=True, json_response=True,
        max_request_body_size=16384, streamable_http_path="/ai-mcp",
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=[s.strip() for s in allowed_hosts if s.strip()], allowed_origins=[]),
    )

    def identity(role: str, *, web_only: bool = False, bound: bool = True) -> RequestIdentity:
        ctx = request_identity.get()
        require(ctx is not None and ctx.role == role, "forbidden")
        require(not web_only or ctx.user_token is not None, "not_supported")
        require(not bound or ctx.telegram_id is None or ctx.telegram_binding is not None,
                "forbidden")
        return ctx

    async def call(method: str, base: str, route: str, *, headers: dict, **kwargs):
        try:
            async with asyncio.timeout(5.0):
                async with httpx.AsyncClient(base_url=base, headers=headers, timeout=5.0,
                                             trust_env=False, transport=transport) as client:
                    return await _response_json(client, method, route, **kwargs)
        except TimeoutError:
            raise Rejected("bank_unavailable") from None

    async def web(ctx: RequestIdentity, method: str, base: str, route: str, **kwargs):
        require(ctx.user_token is not None, "not_supported")
        extra_headers = kwargs.pop("headers", {})
        return await call(method, base, route, headers={
            "Authorization": "Bearer " + ctx.user_token, **extra_headers}, **kwargs)

    async def telegram(ctx: RequestIdentity, method: str, route: str, key: str, **kwargs):
        require(ctx.telegram_id is not None and telegram_configured, "identity_unavailable")
        return await call(method, credit_url, route, headers={"X-Ebank-Service-Key": key}, **kwargs)

    async def binding_for(ctx: RequestIdentity) -> str:
        data = await telegram(ctx, "GET", f"/internal/ai/telegram/link/{ctx.telegram_id}", telegram_key)
        require(isinstance(data, dict))
        if data.get("status") == "UNLINKED":
            raise Rejected("not_linked")
        require(data.get("status") == "LINKED")
        binding = data.get("bindingId")
        require(isinstance(binding, str) and str(uuid.UUID(binding)) == binding)
        return binding

    async def link(ctx: RequestIdentity):
        current = await binding_for(ctx)
        require(ctx.telegram_binding is not None
                and hmac.compare_digest(current, ctx.telegram_binding), "forbidden")

    @server.tool()
    async def telegram_binding() -> AiToolResult:
        """SERVER ONLY: current association epoch, not a model-visible tool or identifier."""
        async def operation():
            ctx = identity("CLIENT", bound=False)
            require(ctx.telegram_id is not None, "not_supported")
            return {"bindingId": await binding_for(ctx)}
        return await result(operation)

    async def result(operation):
        try:
            return AiToolResult(ok=True, data=await operation())
        except Rejected as e:
            return AiToolResult(ok=False, code=e.code)
        except (TypeError, ValueError, KeyError, InvalidOperation):
            return AiToolResult(ok=False, code="bank_invalid_response")
        except Exception:
            # Avoid handing a raw exception (which may hold request headers or
            # private response data) to FastMCP's model-facing error formatter.
            logging.getLogger(__name__).warning("AI MCP internal operation failed")
            return AiToolResult(ok=False, code="bank_unavailable")

    @server.custom_route("/ai-health", methods=["GET"], include_in_schema=False)
    async def health(request):
        return JSONResponse({"status": "UP" if configured else "DOWN"},
                            status_code=200 if configured else 503)

    @server.tool()
    async def my_accounts() -> AiToolResult:
        """Comptes personnels du client web connecté (identifiants masqués, soldes en MAD)."""
        async def operation():
            ctx = identity("CLIENT", web_only=True)
            data = _accounts(await web(ctx, "GET", account_url, "/api/accounts"))
            return {"items": data[:100], "totalElements": len(data), "truncated": len(data) > 100}
        return await result(operation)

    @server.tool()
    async def my_balance() -> AiToolResult:
        """Solde total personnel du client web, calculé exactement en MAD, et nombre de comptes."""
        async def operation():
            ctx = identity("CLIENT", web_only=True)
            data = _accounts(await web(ctx, "GET", account_url, "/api/accounts"))
            total = sum((Decimal(x["balance"]) for x in data), Decimal(0))
            return {"totalBalance": format(total, ".2f"), "currency": "MAD", "accountCount": len(data)}
        return await result(operation)

    @server.tool()
    async def my_credits() -> AiToolResult:
        """Derniers crédits du propriétaire et total (web), dix derniers crédits (Telegram)."""
        async def operation():
            ctx = identity("CLIENT")
            if ctx.user_token:
                data = await web(ctx, "GET", credit_url, "/api/credits/page", params={"page": 0, "size": 20})
                require(isinstance(data, dict) and isinstance(data.get("items"), list)
                        and type(data.get("totalElements")) is int
                        and data["totalElements"] >= len(data["items"]))
                return {"items": [_credit(x) for x in data["items"][:20]],
                        "totalElements": data["totalElements"],
                        "truncated": data["totalElements"] > min(len(data["items"]), 20)}
            data = await telegram(ctx, "GET", "/internal/ai/telegram/credits", telegram_key,
                                  params={"telegramUserId": ctx.telegram_id,
                                          "bindingId": ctx.telegram_binding})
            require(isinstance(data, list))
            # The Telegram API is a recent-history query; do not claim a total.
            return {"items": [_credit(x) for x in data[:10]], "totalElements": None,
                    "scope": "recent_only"}
        return await result(operation)

    @server.tool()
    async def credit_status(reference: Reference) -> AiToolResult:
        """État et motif de décision d'un crédit appartenant au client connecté."""
        async def operation():
            ctx = identity("CLIENT")
            # Safe also when called outside the MCP schema validator.
            require(isinstance(reference, str) and bool(re.fullmatch(r"[A-Za-z0-9_-]{1,64}", reference)),
                    "invalid_request")
            if ctx.user_token:
                data = await web(ctx, "GET", credit_url, f"/api/credits/{reference}")
            else:
                data = await telegram(ctx, "GET", f"/internal/ai/telegram/credits/{reference}", telegram_key,
                                      params={"telegramUserId": ctx.telegram_id,
                                              "bindingId": ctx.telegram_binding})
            record = _credit(data)
            require(record["reference"] == reference)
            return record
        return await result(operation)

    @server.tool()
    async def my_notifications() -> AiToolResult:
        """Dernières notifications Kafka persistées du client web connecté."""
        async def operation():
            ctx = identity("CLIENT", web_only=True)
            data = await web(ctx, "GET", notification_url, "/api/notifications", params={"limit": 20})
            require(isinstance(data, list))
            items = []
            for item in data[:20]:
                require(isinstance(item, dict))
                items.append({"reference": _text(item.get("reference"), 64),
                              "status": _status(item.get("status")),
                              "channel": _channel(item.get("channel")),
                              "occurredAt": _text(item.get("occurredAt"), 64)})
            return {"items": items, "scope": "recent_only"}
        return await result(operation)

    @server.tool()
    async def advisor_statistics() -> AiToolResult:
        """Statistiques agrégées du conseiller, sans information personnelle."""
        async def operation():
            ctx = identity("CONSEILLER", web_only=True)
            data = await web(ctx, "GET", credit_url, "/api/advisor/stats")
            stats = _counts(data)
            seconds = data.get("averageProcessingSeconds")
            if seconds is None:
                stats["averageProcessingSeconds"] = None
            else:
                require(isinstance(seconds, (int, Decimal)) and not isinstance(seconds, bool)
                        and Decimal(seconds).is_finite() and seconds >= 0)
                stats["averageProcessingSeconds"] = str(seconds)
            return stats
        return await result(operation)

    @server.tool()
    async def pending_summary() -> AiToolResult:
        """Résumé agrégé des demandes en attente pour le conseiller, sans données personnelles."""
        async def operation():
            ctx = identity("CONSEILLER", web_only=True)
            data = await web(ctx, "GET", credit_url, "/api/advisor/stats")
            return _counts(data)
        return await result(operation)

    @server.tool()
    async def portfolio_summary() -> AiToolResult:
        """Résumé agrégé du portefeuille du gestionnaire (ADMIN), aucune identité client."""
        async def operation():
            ctx = identity("ADMIN", web_only=True)
            # Downstream ADMIN authorization and upstream verified role are both
            # required. No individual record is returned from this tool.
            customers = await web(ctx, "GET", customer_url, "/api/customers")
            accounts = _accounts(await web(ctx, "GET", account_url, "/api/accounts"))
            require(isinstance(customers, list))
            total = sum((Decimal(row["balance"]) for row in accounts), Decimal(0))
            return {"customerCount": len(customers), "accountCount": len(accounts),
                    "totalBalance": format(total, ".2f"), "currency": "MAD",
                    "currentAccounts": sum(x["type"] == "CURRENT" for x in accounts),
                    "savingsAccounts": sum(x["type"] == "SAVINGS" for x in accounts)}
        return await result(operation)

    @server.tool()
    async def customer_directory() -> AiToolResult:
        """Nombre de clients enregistrés pour le gestionnaire, jamais de noms ni d'e-mails."""
        async def operation():
            ctx = identity("ADMIN", web_only=True)
            customers = await web(ctx, "GET", customer_url, "/api/customers")
            require(isinstance(customers, list))
            return {"customerCount": len(customers), "individualRecordsHidden": True}
        return await result(operation)

    @server.tool()
    async def prepare_credit(amount: Amount, durationMonths: Months) -> AiToolResult:
        """Valider et préparer une demande; aucun crédit n'est inséré, confirmation requise."""
        async def operation():
            ctx = identity("CLIENT")
            value = _credit_amount(amount, durationMonths)
            if ctx.user_token:
                linked = await web(ctx, "GET", customer_url, "/api/customers/me")
                require(isinstance(linked, dict) and type(linked.get("id")) is int
                        and linked["id"] > 0, "forbidden")
            else:
                await link(ctx)
            return {"amount": value, "durationMonths": durationMonths, "currency": "MAD",
                    "confirmationRequired": True}
        return await result(operation)

    @server.tool()
    async def submit_confirmed_credit(amount: Amount, durationMonths: Months, idempotencyKey: Intent) -> AiToolResult:
        """SOUS CONTRÔLE DU SERVEUR UNIQUEMENT. Soumission après confirmation explicite, jamais par le modèle."""
        async def operation():
            ctx = identity("CLIENT")
            require(ctx.confirmed, "confirmation_required")
            value = _credit_amount(amount, durationMonths)
            require(isinstance(idempotencyKey, str) and bool(re.fullmatch(r"[A-Za-z0-9_-]{12,96}",
                                                                          idempotencyKey)), "invalid_request")
            # JSON numeric BigDecimal exactness: a decimal string is accepted by
            # the existing Jackson BigDecimal input. No binary float conversion.
            if ctx.user_token:
                data = await web(ctx, "POST", credit_url, "/api/credits",
                                 headers={"Idempotency-Key": idempotencyKey},
                                 json={"amount": value, "durationMonths": durationMonths})
            else:
                await link(ctx)
                # Existing grant endpoint binds an intent to verified association
                # and exact request, prevents duplicates, expiry and link reuse.
                issued = await telegram(ctx, "POST", "/internal/ai/telegram/grants", telegram_key,
                                        json={"telegramUserId": ctx.telegram_id, "bindingId": ctx.telegram_binding,
                                              "amount": value, "durationMonths": durationMonths,
                                              "intentId": idempotencyKey})
                require(isinstance(issued, dict) and isinstance(issued.get("grant"), str)
                        and bool(re.fullmatch(r"[A-Za-z0-9_-]{16,96}", issued["grant"])))
                data = await telegram(ctx, "POST", "/internal/mcp/credits", credit_key,
                                      json={"grant": issued["grant"]})
            record = _credit(data)
            require(record["amount"] == value and record["durationMonths"] == durationMonths)
            return record
        return await result(operation)

    application = server.streamable_http_app()

    class PrivateAiAuth:
        def __init__(self, app):
            self.app = app

        async def __call__(self, scope, receive, send):
            if scope["type"] != "http" or scope.get("path") == "/ai-health":
                return await self.app(scope, receive, send)
            try:
                credentials = _header(scope, b"authorization")
                require(configured and credentials is not None and hmac.compare_digest(
                    credentials, f"Bearer {ai_secret}".encode()), "forbidden")
                token = _header(scope, b"x-ebank-user-token")
                telegram_id = _header(scope, b"x-ebank-telegram-id")
                conf = _header(scope, b"x-ebank-confirmation")
                binding_header = _header(scope, b"x-ebank-telegram-binding")
                # Discovery/initialize may omit identity, but every tool checks.
                # Never accept both kinds of identities, duplicated headers or
                # an unrecognized confirmation credential.
                require(not (token is not None and telegram_id is not None), "forbidden")
                require(binding_header is None or telegram_id is not None, "forbidden")
                confirmed = conf is not None
                require(not confirmed or (token is not None or
                                           (telegram_id is not None and binding_header is not None)),
                        "forbidden")
                if confirmed:
                    require(hmac.compare_digest(conf, confirmation_secret.encode()), "forbidden")
                identity_value = None
                if token is not None:
                    text = token.decode("ascii")
                    role = await verifier.verify(text)
                    identity_value = RequestIdentity(role, user_token=text, confirmed=confirmed)
                elif telegram_id is not None:
                    require(bool(re.fullmatch(rb"[1-9][0-9]{0,15}", telegram_id))
                            and int(telegram_id) <= 2**52-1, "forbidden")
                    binding_text = binding_header.decode("ascii") if binding_header is not None else None
                    if binding_text is not None:
                        require(str(uuid.UUID(binding_text)) == binding_text, "forbidden")
                    identity_value = RequestIdentity("CLIENT", telegram_id=int(telegram_id),
                                                     telegram_binding=binding_text, confirmed=confirmed)
            except Rejected as e:
                return await _deny(scope, receive, send, 503 if e.code == "identity_unavailable" else 401)
            except (UnicodeError, ValueError, TypeError):
                return await _deny(scope, receive, send)
            except Exception:
                logging.getLogger(__name__).warning("AI MCP identity validation failed")
                return await _deny(scope, receive, send, 503)
            state = request_identity.set(identity_value)
            try:
                return await self.app(scope, receive, send)
            finally:
                request_identity.reset(state)

    application.add_middleware(PrivateAiAuth)
    return application


def combine_apps(legacy, ai):
    """Route only exact AI paths to a separate FastMCP application/session.

    A single Uvicorn process owns two independent Streamable HTTP lifespans.
    The old /health and /mcp authentication and registration are not changed.
    """
    from starlette.applications import Starlette

    @asynccontextmanager
    async def lifespan(_app):
        async with AsyncExitStack() as stack:
            await stack.enter_async_context(legacy.router.lifespan_context(legacy))
            await stack.enter_async_context(ai.router.lifespan_context(ai))
            yield

    class Dispatch:
        def __init__(self, app):
            self.app = app

        async def __call__(self, scope, receive, send):
            if scope["type"] == "http":
                target = ai if scope.get("path") in ("/ai-mcp", "/ai-health") else legacy
                return await target(scope, receive, send)
            return await self.app(scope, receive, send)

    app = Starlette(lifespan=lifespan)
    app.add_middleware(Dispatch)
    return app
