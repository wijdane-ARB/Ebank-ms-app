"""Disposable loopback-only MCP HTTP fixture for real Java client protocol tests.

Uses generated fictional JWTs, HTTPX mocked banking endpoints, no Docker.
Never built into MCP production image; no official credentials or data.
"""
import argparse
import json
import os
import time
from pathlib import Path

import httpx
import uvicorn
from starlette.responses import JSONResponse

import test_ai_mcp as fixture
from ai_mcp import combine_apps, create_ai_app
from app import create_app


class MockBank(fixture.TestAiMcp):
    def __init__(self, seed_subjects=False):
        super().__init__("test_real_sdk_streamable_client_initialize_list_and_call")
        expires = int(time.time()) + 3600
        subjects = [f"f0b00000-0000-4000-8000-00000000000{x}" for x in range(1, 5)] if seed_subjects else ["one", "two", "three", "four"]
        self.client_token = fixture.token("CLIENT", subject=subjects[0], exp=expires)
        self.client2_token = fixture.token("CLIENT", subject=subjects[1], exp=expires)
        self.admin_token = fixture.token("ADMIN", subject=subjects[3], exp=expires)
        self.advisor_token = fixture.token("CONSEILLER", subject=subjects[2], exp=expires)
        self.tokens = {self.client_token: "CLIENT", self.client2_token: "CLIENT",
                       self.admin_token: "ADMIN", self.advisor_token: "CONSEILLER"}
        self.calls = []
        self.posts = []
        self.fail_next_submit = False
        self.rebind = fixture.BINDING
        self.pending = {}

    def backend(self, req):
        # Override submission mock to return an actual pending fictional record
        # and model backend idempotency. All other tools reuse test fixtures.
        if req.url.path == "/api/credits" and req.method == "POST":
            token = req.headers.get("Authorization", "").removeprefix("Bearer ")
            if self.tokens.get(token) != "CLIENT":
                return httpx.Response(403)
            intent = req.headers["Idempotency-Key"]
            body = json.loads(req.content)
            self.posts.append((intent, body, token))
            key = (token, intent)
            previous = self.pending.get(key)
            if previous:
                if previous["body"] != body:
                    return httpx.Response(409)
                return httpx.Response(201, json=previous["result"])
            record = dict(fixture.credit("CR-FIXTURE-" + str(len(self.pending) + 1)), status="PENDING",
                          amount=body["amount"], durationMonths=body["durationMonths"], decisionReason=None)
            self.pending[key] = {"body": body, "result": record}
            return httpx.Response(201, json=record)
        if req.url.path.startswith("/api/credits/CR-FIXTURE-"):
            token = req.headers.get("Authorization", "").removeprefix("Bearer ")
            for (owner, _), entry in self.pending.items():
                if owner == token and req.url.path.endswith(entry["result"]["reference"]):
                    return httpx.Response(200, json=entry["result"])
            return httpx.Response(404)
        return super().backend(req)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=18862)
    parser.add_argument("--fixture-out", type=Path, required=True)
    parser.add_argument("--real-banking-ports", nargs=4, type=int,
                        metavar=("CUSTOMER", "ACCOUNT", "CREDIT", "NOTIFICATION"),
                        help="Opt-in isolated local Java test backends only, distinct loopback ports 18000-18999. Never official/Docker volumes.")
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("Choose an unprivileged local test port")
    out = args.fixture_out.resolve()
    # Exclusive file create: never overwrite any existing metadata.
    if out.exists():
        parser.error("Fixture output already exists; choose a fresh disposable path")
    # Real process mode is restricted to high-numbered disposable local ports.
    # No user-supplied host, no production port, no external provider.
    real = args.real_banking_ports is not None
    if real and (len(set(args.real_banking_ports + [args.port])) != 5 or
                 not all(18000 <= port <= 18999 for port in args.real_banking_ports + [args.port])):
        parser.error("Use four distinct isolated loopback banking ports and a different fixture port in 18000-18999")
    base = f"http://localhost:{args.port}"
    fixture.ISSUER = base + "/fiction"
    fixture.JWKS = base + "/fiction/certs"
    bank = MockBank(seed_subjects=real)
    transport = None if real else httpx.MockTransport(bank.backend)
    urls = {}
    if real:
        urls = dict(zip(("customer_url", "account_url", "credit_url", "notification_url"),
                        (f"http://127.0.0.1:{port}" for port in args.real_banking_ports)))
    legacy = create_app(bot_secret=fixture.BOT_SECRET, credit_key=fixture.CREDIT_KEY,
                        transport=transport, credit_url=urls.get("credit_url"))
    ai = create_ai_app(ai_secret=fixture.AI_SECRET, confirmation_secret=fixture.CONFIRM_SECRET,
                       bot_secret=fixture.BOT_SECRET, credit_key=fixture.CREDIT_KEY,
                       telegram_key=fixture.TELEGRAM_KEY, issuer=fixture.ISSUER,
                       jwks_url=fixture.JWKS, transport=transport, **urls)
    combined = combine_apps(legacy, ai)

    async def application(scope, receive, send):
        if scope["type"] == "http":
            path = scope.get("path")
            if path == "/fiction/certs":
                return await JSONResponse({"keys": [fixture.JWK]})(scope, receive, send)
            if path == "/fiction/evidence":
                # Counts only, never return JWTs, passwords, keys or request details.
                if real:
                    return await JSONResponse({"fixtureOnly": True, "bankMocked": False,
                                               "note": "Inspect isolated banking service results separately."})(scope, receive, send)
                return await JSONResponse({"fixtureOnly": True, "bankMocked": True,
                                           "webSubmitCalls": sum(p[0] is not None for p in bank.posts),
                                           "distinctWebCredits": len(bank.pending),
                                           "mockedBankCalls": len(bank.calls)})(scope, receive, send)
        return await combined(scope, receive, send)

    # These are synthetic test credentials signed by an ephemeral fictional
    # realm key, not credentials for E-Bank or an external account.
    meta = {"fixtureOnly": True, "bankMocked": not real, "issuer": fixture.ISSUER, "jwks": fixture.JWKS,
            "mcpUrl": base + "/ai-mcp", "mcpAiSecret": fixture.AI_SECRET,
            "mcpBankKey": fixture.CREDIT_KEY, "telegramBankKey": fixture.TELEGRAM_KEY,
            "legacyBotSecret": fixture.BOT_SECRET, "telegramLegacyBotKey": "f" * 48,
            "mcpConfirmationSecret": fixture.CONFIRM_SECRET,
            "clientToken": bank.client_token, "otherClientToken": bank.client2_token,
            "advisorToken": bank.advisor_token, "adminToken": bank.admin_token,
            "telegramId": "12345", "telegramBinding": fixture.BINDING}
    with out.open("x", encoding="utf-8") as f:
        json.dump(meta, f)
    print("Fictional test fixture only; listening on 127.0.0.1:" + str(args.port), flush=True)
    uvicorn.run(application, host="127.0.0.1", port=args.port, access_log=False, lifespan="on")


if __name__ == "__main__":
    main()
