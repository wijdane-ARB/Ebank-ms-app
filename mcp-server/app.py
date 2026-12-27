"""Private E-Bank credit tools over MCP Streamable HTTP."""
import hmac
import logging
import os
from typing import Annotated

import httpx
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, Field
from starlette.requests import Request
from starlette.responses import JSONResponse

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
TelegramId = Annotated[int, Field(gt=0, le=2**52-1)]
Grant = Annotated[str, Field(min_length=16, max_length=256, pattern=r"^[A-Za-z0-9_-]+$")]
Reference = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")]


class CreditToolResult(BaseModel):
    ok: bool
    data: dict | list | None = None
    code: str | None = None


def create_app(*, bot_secret=None, credit_key=None, credit_url=None, transport=None):
    bot_secret = bot_secret if bot_secret is not None else os.getenv("MCP_BOT_SECRET", "")
    credit_key = credit_key if credit_key is not None else os.getenv("EBANK_MCP_KEY", "")
    credit_url = credit_url or os.getenv("CREDIT_BASE_URL", "http://credit-service:8058")
    configured = len(bot_secret) >= 24 and len(credit_key) >= 24
    allowed_hosts = os.environ.get("MCP_ALLOWED_HOSTS", "mcp-server:*,localhost:*,127.0.0.1:*,mcp-server,localhost,127.0.0.1").split(",")
    server = FastMCP(
        "E-Bank Crédit", stateless_http=True, json_response=True, max_request_body_size=16384,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=True,
            allowed_hosts=[s.strip() for s in allowed_hosts if s.strip()], allowed_origins=[])
    )

    async def credit(method, route, **kwargs):
        async with httpx.AsyncClient(
            base_url=credit_url, headers={"X-Ebank-Service-Key": credit_key},
            timeout=5.0, transport=transport, trust_env=False
        ) as client:
            try:
                response = await client.request(method, route, **kwargs)
            except httpx.HTTPError:
                return CreditToolResult(ok=False, code="credit_unavailable")
        if 200 <= response.status_code < 300:
            try:
                data = response.json()
            except ValueError:
                return CreditToolResult(ok=False, code="credit_invalid_response")
            allowed = {"reference", "amount", "durationMonths", "status", "channel", "submittedAt", "decidedAt", "decisionReason"}
            def trim(item):
                return {k: v for k, v in item.items() if k in allowed}
            if isinstance(data, dict):
                return CreditToolResult(ok=True, data=trim(data))
            if isinstance(data, list) and all(isinstance(item, dict) for item in data):
                return CreditToolResult(ok=True, data=[trim(item) for item in data])
            return CreditToolResult(ok=False, code="credit_invalid_response")
        return CreditToolResult(ok=False, code={
            400: "invalid_request", 401: "forbidden", 403: "forbidden",
            404: "not_found", 409: "conflict", 410: "expired", 422: "invalid_request",
        }.get(response.status_code, "credit_unavailable"))

    @server.custom_route("/health", methods=["GET"], include_in_schema=False)
    async def health(request: Request):
        return JSONResponse({"status": "UP" if configured else "DOWN"},
                            status_code=200 if configured else 503)

    @server.tool()
    async def submit_credit_request(grant: Grant) -> CreditToolResult:
        """Submit a credit request using only a short-lived grant from an explicitly confirmed private conversation."""
        return await credit("POST", "/internal/mcp/credits", json={"grant": grant})

    @server.tool()
    async def get_credit_request_status(reference: Reference, telegramUserId: TelegramId) -> CreditToolResult:
        """Read a reference only for the customer's verified numeric Telegram identity."""
        return await credit("GET", f"/internal/mcp/credits/{reference}", params={"telegramUserId": telegramUserId})

    @server.tool()
    async def list_my_credit_requests(telegramUserId: TelegramId) -> CreditToolResult:
        """Read the credits of the customer associated with the verified numeric Telegram identity."""
        return await credit("GET", "/internal/mcp/credits", params={"telegramUserId": telegramUserId})

    application = server.streamable_http_app()

    class PrivateAuth:
        def __init__(self, app):
            self.app = app

        async def __call__(self, scope, receive, send):
            if scope["type"] == "http" and scope.get("path") != "/health":
                credentials = [value for name, value in scope["headers"] if name.lower() == b"authorization"]
                expected = f"Bearer {bot_secret}".encode()
                if not configured or len(credentials) != 1 or not hmac.compare_digest(credentials[0], expected):
                    response = JSONResponse({"error": "unauthorized"}, status_code=401,
                                            headers={"WWW-Authenticate": "Bearer"})
                    return await response(scope, receive, send)
            await self.app(scope, receive, send)

    application.add_middleware(PrivateAuth)
    return application


try:
    from ai_mcp import combine_apps, create_ai_app
except ModuleNotFoundError as exc:
    # Legacy regression tests load this file with spec_from_file_location,
    # without adding its directory to sys.path. Load only our exact sibling.
    if exc.name != "ai_mcp":
        raise
    import importlib.util
    import sys
    from pathlib import Path
    spec = importlib.util.spec_from_file_location("_ebank_ai_mcp", Path(__file__).with_name("ai_mcp.py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    combine_apps, create_ai_app = module.combine_apps, module.create_ai_app

app = combine_apps(create_app(), create_ai_app())
