"""Actual MCP JSON-RPC over ASGI; downstream banking/Keycloak responses are fictional mocks.

No Docker, production data, model-provider call or real credentials.
Run with Python -B -m unittest -v test_ai_mcp.
"""
import asyncio
import json
import time
import unittest
import uuid

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from ai_mcp import combine_apps, create_ai_app
from app import create_app

AI_SECRET = "a" * 48
CONFIRM_SECRET = "b" * 48
BOT_SECRET = "c" * 48
CREDIT_KEY = "d" * 48
TELEGRAM_KEY = "e" * 48
ISSUER = "http://fake-keycloak.example/realms/fiction"
JWKS = "http://keycloak:8080/fiction/certs"
BINDING = "bc975b59-1273-4274-a7a1-0b9af836b111"
OLD_BINDING = "bc975b59-1273-4274-a7a1-0b9af836b112"
GRANT = "FictionalGrant0123456789"
REF = "CR-DEMO-PRIVATE"
PRIVATE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
JWK = jwt.algorithms.RSAAlgorithm.to_jwk(PRIVATE_KEY.public_key(), as_dict=True)
JWK.update({"kid": "test-key", "alg": "RS256", "use": "sig"})


def token(role, subject="one", **override):
    claims = {
        "iss": ISSUER, "aud": ["ebank-api"], "sub": subject,
        "exp": int(time.time()) + 120, "iat": int(time.time()) - 1,
        "typ": "Bearer", "realm_access": {"roles": [role]},
        "sid": str(uuid.uuid5(uuid.NAMESPACE_URL, "fiction-only/" + subject)),
        "jti": str(uuid.uuid4()),
    }
    claims.update(override)
    return jwt.encode(claims, PRIVATE_KEY, algorithm="RS256", headers={"kid": "test-key"})


def credit(reference=REF):
    return {"id": 654, "customerId": 1234, "reference": reference, "amount": 123.45,
            "durationMonths": 24, "status": "REJECTED", "channel": "ANGULAR",
            "submittedAt": "2026-12-27T00:00:00Z", "decidedAt": None, "advisorId": "PII",
            "decisionReason": "Fictional reason"}


class TestAiMcp(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client_token = token("CLIENT")
        self.client2_token = token("CLIENT", subject="two")
        self.admin_token = token("ADMIN")
        self.advisor_token = token("CONSEILLER")
        self.tokens = {self.client_token: "CLIENT", self.client2_token: "CLIENT",
                       self.admin_token: "ADMIN", self.advisor_token: "CONSEILLER"}
        self.calls = []
        self.posts = []
        self.fail_next_submit = False
        self.rebind = BINDING
        transport = httpx.MockTransport(self.backend)
        legacy = create_app(bot_secret=BOT_SECRET, credit_key=CREDIT_KEY, transport=transport)
        ai = create_ai_app(ai_secret=AI_SECRET, confirmation_secret=CONFIRM_SECRET,
                           bot_secret=BOT_SECRET, credit_key=CREDIT_KEY, telegram_key=TELEGRAM_KEY,
                           issuer=ISSUER, jwks_url=JWKS, transport=transport)
        self.app = combine_apps(legacy, ai)
        self.lifespan_ready = asyncio.Event()
        self.lifespan_stop = asyncio.Event()

        async def app_lifespan():
            # anyio task groups must enter/exit in the same task. unittest's
            # asyncSetUp/asyncTearDown execute in separate asyncio tasks.
            async with self.app.router.lifespan_context(self.app):
                self.lifespan_ready.set()
                await self.lifespan_stop.wait()

        self.lifespan_task = asyncio.create_task(app_lifespan())
        await asyncio.wait_for(self.lifespan_ready.wait(), timeout=10)
        self.http = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app),
                                      base_url="http://localhost:8062")
        self.rpc_id = 0

    async def asyncTearDown(self):
        await self.http.aclose()
        self.lifespan_stop.set()
        await self.lifespan_task

    def backend(self, req):
        # Mocks assert that banking calls receive only private transport credentials
        # and exactly the forwarded original JWT, never a role or identity from input.
        path = req.url.path
        base = req.url.host
        auth = req.headers.get("Authorization", "")
        presented = auth.removeprefix("Bearer ")
        role = self.tokens.get(presented)
        self.calls.append((req.method, base, path))
        if path == "/fiction/certs":
            if auth:
                raise AssertionError("JWT unexpectedly forwarded to JWKS")
            return httpx.Response(200, json={"keys": [JWK]})
        if path == "/api/accounts":
            if role == "CLIENT":
                value = "100.01" if presented == self.client_token else "200.02"
                return httpx.Response(200, json=[{"id": "PRIVATE-ACCOUNT-5678", "type": "SAVINGS", "balance": value,
                                                  "customerId": 324, "email": "never_return@example.invalid"}])
            if role == "ADMIN":
                return httpx.Response(200, json=[{"id": "ADMIN-OTHER-4321", "type": "CURRENT", "balance": "77.89",
                                                  "customerId": 555, "email": "other-client@example.invalid"}])
            return httpx.Response(403)
        if path == "/api/customers/me":
            return httpx.Response(200, json={"id": 1234, "name": "Do not disclose"}) if role == "CLIENT" else httpx.Response(403)
        if path == "/api/customers":
            return httpx.Response(200, json=[{"id": 1234, "email": "other@example.invalid",
                                              "name": "Other Customer"}]) if role == "ADMIN" else httpx.Response(403)
        if path == "/api/advisor/stats":
            return httpx.Response(200, json={"pending": 5, "accepted": 7, "rejected": 3, "averageProcessingSeconds": 1.5,
                                              "customerEmail": "forbidden@example.invalid"}) if role == "CONSEILLER" else httpx.Response(403)
        if path == "/api/credits/page" and req.method == "GET":
            self.assertEqual(role, "CLIENT")
            return httpx.Response(200, json={"items": [credit()], "totalElements": 52, "page": 0})
        if path == "/api/credits/" + REF:
            return httpx.Response(200, json=credit()) if presented == self.client_token else httpx.Response(404)
        if path == "/api/notifications":
            self.assertEqual(role, "CLIENT")
            return httpx.Response(200, json=[{"reference": REF, "status": "REJECTED",
                                              "channel": "ANGULAR", "occurredAt": "2026-12-27T00:00:00Z",
                                              "ownerKey": "private-owner"}])
        if path == "/api/credits" and req.method == "POST":
            self.assertEqual(role, "CLIENT")
            self.posts.append((req.headers["Idempotency-Key"], json.loads(req.content), presented))
            if self.fail_next_submit:
                self.fail_next_submit = False
                raise httpx.ConnectError("fictional outage", request=req)
            return httpx.Response(201, json=credit())
        if path.startswith("/internal/ai/telegram/"):
            self.assertEqual(req.headers.get("X-Ebank-Service-Key"), TELEGRAM_KEY)
            self.assertFalse(auth)
            if path == "/internal/ai/telegram/link/12345":
                if self.rebind == "403":
                    return httpx.Response(403)
                if self.rebind == "UNLINKED":
                    return httpx.Response(200, json={"status": "UNLINKED"})
                return httpx.Response(200, json={"status": "LINKED", "bindingId": self.rebind})
            if path == "/internal/ai/telegram/grants":
                body = json.loads(req.content)
                self.posts.append((None, body, None))
                if body.get("bindingId") != self.rebind:
                    return httpx.Response(403)
                return httpx.Response(200, json={"grant": GRANT})
            self.assertEqual(req.url.params["telegramUserId"], "12345")
            if req.url.params["bindingId"] != self.rebind:
                return httpx.Response(403)
            if path == "/internal/ai/telegram/credits":
                return httpx.Response(200, json=[credit()])
            if path == "/internal/ai/telegram/credits/" + REF:
                return httpx.Response(200, json=credit())
        if path == "/internal/mcp/credits" and req.method == "POST":
            self.assertEqual(req.headers.get("X-Ebank-Service-Key"), CREDIT_KEY)
            self.assertEqual(json.loads(req.content), {"grant": GRANT})
            self.posts.append((None, json.loads(req.content), None))
            return httpx.Response(200, json=credit())
        return httpx.Response(404)

    async def rpc(self, method, params=None, *, extra=None, secret=AI_SECRET,
                  path="/ai-mcp", expected=200):
        self.rpc_id += 1
        headers = [("Accept", "application/json, text/event-stream"),
                   ("MCP-Protocol-Version", "2025-06-18")]
        if secret is not None:
            headers.append(("Authorization", "Bearer " + secret))
        if extra:
            headers.extend(extra)
        response = await self.http.post(path, json={"jsonrpc": "2.0", "id": self.rpc_id,
                                                   "method": method, "params": params or {}},
                                        headers=headers)
        self.assertEqual(response.status_code, expected, response.text)
        return response.json()

    def web_headers(self, token=None, *, confirmed=False):
        headers = [("X-Ebank-User-Token", token or self.client_token)]
        if confirmed:
            headers.append(("X-Ebank-Confirmation", CONFIRM_SECRET))
        return headers

    def tg_headers(self, binding=BINDING, *, confirmed=False):
        headers = [("X-Ebank-Telegram-Id", "12345")]
        if binding is not None:
            headers.append(("X-Ebank-Telegram-Binding", binding))
        if confirmed:
            headers.append(("X-Ebank-Confirmation", CONFIRM_SECRET))
        return headers

    async def tool(self, name, arguments=None, headers=None):
        result = await self.rpc("tools/call", {"name": name, "arguments": arguments or {}}, extra=headers)
        self.assertNotIn("error", result)
        payload = result["result"]
        self.assertFalse(payload.get("isError", False), payload)
        return payload["structuredContent"]

    async def test_legacy_and_ai_discovery_are_isolated(self):
        response = await self.http.get("/health")
        self.assertEqual(response.status_code, 200)
        response = await self.http.get("/ai-health")
        self.assertEqual(response.status_code, 200)
        old = await self.rpc("tools/list", secret=BOT_SECRET, path="/mcp")
        self.assertEqual({x["name"] for x in old["result"]["tools"]},
                         {"submit_credit_request", "get_credit_request_status", "list_my_credit_requests"})
        await self.rpc("tools/list", secret=BOT_SECRET, expected=401)
        await self.rpc("tools/list", secret=AI_SECRET, path="/mcp", expected=401)
        await self.rpc("tools/list", secret=None, expected=401)
        new = await self.rpc("tools/list")
        names = {x["name"] for x in new["result"]["tools"]}
        self.assertEqual(names, {"my_accounts", "my_balance", "my_credits", "credit_status",
                                 "my_notifications", "advisor_statistics", "pending_summary",
                                 "portfolio_summary", "customer_directory", "prepare_credit",
                                 "submit_confirmed_credit", "telegram_binding"})
        for item in new["result"]["tools"]:
            self.assertNotIn("token", json.dumps(item.get("inputSchema", {})).lower())
        result = await self.tool("my_balance")
        self.assertEqual(result["code"], "forbidden")
        self.assertFalse(self.calls)

    async def test_real_sdk_streamable_client_initialize_list_and_call(self):
        # Genuine Python MCP SDK protocol negotiation over ASGI HTTP transport,
        # with mocked downstream APIs, distinct from a live Docker test.
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            headers={"Authorization": "Bearer " + AI_SECRET,
                     "X-Ebank-User-Token": self.client_token},
            timeout=15, trust_env=False,
        ) as http_client:
            async with streamable_http_client(
                "http://localhost:8062/ai-mcp", http_client=http_client
            ) as (read, write, _):
                async with ClientSession(read, write) as session:
                    init = await session.initialize()
                    self.assertTrue(init.protocolVersion)
                    discovery = await session.list_tools()
                    names = {item.name for item in discovery.tools}
                    self.assertIn("my_balance", names)
                    result = await session.call_tool("my_balance", {})
                    self.assertFalse(result.isError)
                    self.assertEqual(result.structuredContent["data"]["totalBalance"], "100.01")
    async def test_verified_role_jwt_rejects_bad_token_and_mixed_headers(self):
        invalid = [
            "none.bad.token",
            self.client_token[:-5] + "aaaaa",
            token("CLIENT", exp=int(time.time())-20),
            token("CLIENT", aud=["other"]),
            token("CLIENT", iss="http://attacker.invalid"),
            token("CLIENT", typ="Refresh"),
            token("CLIENT", realm_access={"roles": ["CLIENT", "ADMIN"]}),
        ]
        for bad in invalid:
            with self.subTest(bad_kind=len(bad)):
                await self.rpc("tools/list", extra=self.web_headers(bad), expected=401)
        await self.rpc("tools/list", extra=self.web_headers()+self.tg_headers(), expected=401)
        await self.rpc("tools/list", extra=self.web_headers()+self.web_headers(), expected=401)
        await self.rpc("tools/list", extra=self.web_headers()+[("X-Ebank-Telegram-Binding", BINDING)], expected=401)
        await self.rpc("tools/list", extra=self.tg_headers()+[("X-Ebank-Telegram-Binding", BINDING)], expected=401)
        self.assertTrue(all(call[2] == "/fiction/certs" for call in self.calls))

    async def test_concurrent_contexts_and_data_minimization(self):
        one, two = await asyncio.gather(
            self.tool("my_balance", headers=self.web_headers()),
            self.tool("my_balance", headers=self.web_headers(self.client2_token)),
        )
        self.assertEqual(one["data"]["totalBalance"], "100.01")
        self.assertEqual(two["data"]["totalBalance"], "200.02")
        result = await self.tool("my_accounts", headers=self.web_headers())
        self.assertEqual(result["data"]["items"],
                         [{"account": "...5678", "type": "SAVINGS", "balance": "100.01", "currency": "MAD"}])
        self.assertFalse(result["data"]["truncated"])
        serialized = json.dumps(result)
        self.assertNotIn("PRIVATE-ACCOUNT", serialized)
        self.assertNotIn("email", serialized)
        self.assertNotIn("customerId", serialized)
        result = await self.tool("my_credits", headers=self.web_headers())
        self.assertEqual(result["data"]["totalElements"], 52)
        self.assertTrue(result["data"]["truncated"])
        self.assertNotIn("advisorId", json.dumps(result))
        self.assertNotIn("customerId", json.dumps(result))
        result = await self.tool("credit_status", {"reference": REF}, self.web_headers(self.client2_token))
        self.assertEqual(result["code"], "not_found")
        result = await self.tool("my_notifications", headers=self.web_headers())
        self.assertNotIn("ownerKey", json.dumps(result))
        self.assertEqual(result["data"]["items"][0]["reference"], REF)

    async def test_roles_and_aggregate_admin_data(self):
        result = await self.tool("my_accounts", headers=self.web_headers(self.admin_token))
        self.assertEqual(result["code"], "forbidden")
        result = await self.tool("portfolio_summary", headers=self.web_headers())
        self.assertEqual(result["code"], "forbidden")
        result = await self.tool("advisor_statistics", headers=self.web_headers())
        self.assertEqual(result["code"], "forbidden")
        summary = await self.tool("portfolio_summary", headers=self.web_headers(self.admin_token))
        self.assertEqual(summary["data"], {"customerCount": 1, "accountCount": 1, "totalBalance": "77.89",
                                            "currency": "MAD", "currentAccounts": 1, "savingsAccounts": 0})
        self.assertNotIn("other@example.invalid", json.dumps(summary))
        directory = await self.tool("customer_directory", headers=self.web_headers(self.admin_token))
        self.assertEqual(directory["data"], {"customerCount": 1, "individualRecordsHidden": True})
        stats = await self.tool("advisor_statistics", headers=self.web_headers(self.advisor_token))
        self.assertEqual(stats["data"]["total"], 15)
        self.assertEqual(stats["data"]["averageProcessingSeconds"], "1.5")
        self.assertNotIn("customerEmail", json.dumps(stats))
        pending = await self.tool("pending_summary", headers=self.web_headers(self.advisor_token))
        self.assertEqual(pending["data"]["pending"], 5)
        self.assertNotIn("averageProcessingSeconds", pending["data"])

    async def test_prepare_and_submit_are_separate_and_explicit(self):
        args = {"amount": "123.45", "durationMonths": 24}
        prepared = await self.tool("prepare_credit", args, self.web_headers())
        self.assertEqual(prepared["data"], dict(args, currency="MAD", confirmationRequired=True))
        self.assertFalse(self.posts)
        result = await self.tool("submit_confirmed_credit", dict(args, idempotencyKey="fictional-Key-0123"),
                                 self.web_headers())
        self.assertEqual(result["code"], "confirmation_required")
        self.assertFalse(self.posts)
        await self.rpc("tools/call", {"name": "submit_confirmed_credit", "arguments": dict(args, idempotencyKey="fictional-Key-0123")},
                       extra=self.web_headers()+[("X-Ebank-Confirmation", "bad")], expected=401)
        self.assertFalse(self.posts)
        result = await self.tool("prepare_credit", {"amount": "0.00", "durationMonths": 24}, self.web_headers())
        self.assertEqual(result["code"], "invalid_request")
        result = await self.tool("submit_confirmed_credit", dict(args, idempotencyKey="fictional-Key-0123"),
                                 self.web_headers(confirmed=True))
        self.assertTrue(result["ok"])
        self.assertEqual(result["data"]["reference"], REF)
        self.assertEqual(self.posts, [("fictional-Key-0123", args, self.client_token)])
        self.fail_next_submit = True
        result = await self.tool("submit_confirmed_credit", dict(args, idempotencyKey="fictional-Key-0123"),
                                 self.web_headers(confirmed=True))
        self.assertEqual(result["code"], "bank_unavailable")
        self.assertEqual(len(self.posts), 2)  # one attempted POST, no automatic retry

    async def test_binding_discovery_distinguishes_unlinked_and_service_denial(self):
        for marker, code in (("UNLINKED", "not_linked"), ("403", "forbidden"),
                             ("invalid-binding", "bank_invalid_response")):
            self.rebind = marker
            result = await self.tool("telegram_binding", headers=self.tg_headers(None))
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], code)
        self.rebind = BINDING
        self.assertTrue((await self.tool("telegram_binding", headers=self.tg_headers(None)))["ok"])

    async def test_telegram_requires_current_binding_and_scoped_confirmation(self):
        result = await self.tool("my_credits", headers=self.tg_headers(None))
        self.assertEqual(result["code"], "forbidden")
        result = await self.tool("telegram_binding", headers=self.tg_headers(None))
        self.assertEqual(result["data"], {"bindingId": BINDING})
        result = await self.tool("my_credits", headers=self.tg_headers())
        self.assertTrue(result["ok"])
        self.assertIsNone(result["data"]["totalElements"])
        self.assertEqual(result["data"]["scope"], "recent_only")
        result = await self.tool("my_accounts", headers=self.tg_headers())
        self.assertEqual(result["code"], "not_supported")
        args = {"amount": "123.45", "durationMonths": 24}
        prepared = await self.tool("prepare_credit", args, self.tg_headers())
        self.assertTrue(prepared["ok"])
        self.assertFalse(self.posts)
        self.rebind = OLD_BINDING
        result = await self.tool("my_credits", headers=self.tg_headers())
        self.assertEqual(result["code"], "forbidden")
        result = await self.tool("prepare_credit", args, self.tg_headers())
        self.assertEqual(result["code"], "forbidden")
        result = await self.tool("submit_confirmed_credit", dict(args, idempotencyKey="fictional-Key-0123"),
                                 self.tg_headers(confirmed=True))
        self.assertEqual(result["code"], "forbidden")
        self.assertFalse(self.posts)
        self.rebind = BINDING
        result = await self.tool("submit_confirmed_credit", dict(args, idempotencyKey="fictional-Key-0123"),
                                 self.tg_headers(confirmed=True))
        self.assertTrue(result["ok"])
        self.assertEqual(result["data"]["reference"], REF)
        self.assertNotIn(GRANT, json.dumps(result))
        self.assertEqual(self.posts[0][1], dict(args, telegramUserId=12345, bindingId=BINDING,
                                                intentId="fictional-Key-0123"))
        self.assertEqual(self.posts[1][1], {"grant": GRANT})


if __name__ == "__main__":
    unittest.main()
