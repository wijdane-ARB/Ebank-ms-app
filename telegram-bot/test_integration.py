"""Offline Bot API simulation + actual Model Context Protocol, no credentials required."""
import asyncio
from contextlib import AsyncExitStack
from importlib.util import module_from_spec, spec_from_file_location
import json
import logging
import socket
from secrets import token_urlsafe
from pathlib import Path
import unittest

import httpx
import uvicorn
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from bot import Bot, CreditMcp, PrivateCredit, TelegramApi, process_updates

logging.disable(logging.INFO)

path = Path(__file__).resolve().parents[1] / "mcp-server" / "app.py"
spec = spec_from_file_location("ebank_mcp_app", path)
module = module_from_spec(spec)
spec.loader.exec_module(module)

BOT_KEY = token_urlsafe(24)
CREDIT_MCP_KEY = token_urlsafe(24)
PROTOCOL_KEY = token_urlsafe(24)
CREDIT_URL = "http://credit-service:8058"
MCP_URL = "http://mcp-server:8062/mcp"
IDENTITY = 123456789
OTHER = 987654321


def message(text, who=IDENTITY, *, kind="private", chat_id=None):
    return {"message": {"text": text, "chat": {"type": kind, "id": who if chat_id is None else chat_id},
                        "from": {"id": who, "is_bot": False, "username": "irrelevant"}}}


def callback(data, who=IDENTITY):
    return {"callback_query": {"id":"cb", "data":data, "message":{"chat":{"type":"private","id":who}},
                               "from":{"id":who, "is_bot":False}}}


class IntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.stack = AsyncExitStack()
        await self.stack.__aenter__()
        self.addAsyncCleanup(self.stack.aclose)
        self.now = 30
        self.linked = {IDENTITY}
        self.sent = []
        self.bot_calls = []
        self.mcp_calls = []
        self.grants, self.requests = {}, {}
        self.shown_code = None
        self.ack_delay = 0
        self.fail_next_send = False
        http_transport = httpx.MockTransport(self.handle_http)
        asgi = module.create_app(bot_secret=PROTOCOL_KEY, credit_key=CREDIT_MCP_KEY,
                                 credit_url=CREDIT_URL, transport=http_transport)
        ready = asyncio.Event()
        self.stop_lifespan = asyncio.Event()

        async def lifespan():
            async with asgi.router.lifespan_context(asgi):
                ready.set()
                await self.stop_lifespan.wait()

        self.lifespan_task = asyncio.create_task(lifespan())

        async def shutdown_lifespan():
            self.stop_lifespan.set()
            await self.lifespan_task

        self.addAsyncCleanup(shutdown_lifespan)
        await asyncio.wait_for(ready.wait(), 5)
        self.int_client = await self.stack.enter_async_context(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=asgi), headers={"Authorization":"Bearer " + PROTOCOL_KEY}))
        self.external = await self.stack.enter_async_context(httpx.AsyncClient(transport=http_transport))
        self.service = PrivateCredit(self.external, CREDIT_URL, BOT_KEY)
        self.telegram = TelegramApi(self.external, "00000:offline-only")
        self.bot = Bot(self.telegram, self.service, CreditMcp(self.int_client, MCP_URL), now=lambda: self.now)
        self.asgi = asgi

    def handle_http(self, request):
        if request.url.host == "api.telegram.org":
            body = json.loads(request.content)
            if request.url.path.endswith("/sendMessage"):
                if self.fail_next_send:
                    self.fail_next_send = False
                    return httpx.Response(503)
                self.sent.append(body)
            elif request.url.path.endswith("/getUpdates"):
                self.assertEqual(body["allowed_updates"], ["message", "callback_query"])
                return httpx.Response(200, json={"ok":True,"result":[message("/help")]})
            else:
                self.assertTrue(request.url.path.endswith("/answerCallbackQuery"))
                self.now += self.ack_delay
            return httpx.Response(200, json={"ok":True,"result":True})
        path = request.url.path
        tag = request.headers.get("X-Ebank-Service-Key")
        body = json.loads(request.content) if request.content else {}
        if path.startswith("/internal/telegram/"):
            self.assertEqual(tag, BOT_KEY)
            self.bot_calls.append((path, body))
            if path == "/internal/telegram/link/redeem":
                if body["token"] != "short-lived-fixture" or self.shown_code:
                    return httpx.Response(410)
                self.shown_code = body["telegramUserId"]
                return httpx.Response(200, json={"code":"617208"})
            if path == "/internal/telegram/grants":
                if body["telegramUserId"] not in self.linked:
                    return httpx.Response(403)
                grant = self.grants.setdefault(body["intentId"], (body, "g" + body["intentId"]))[1]
                return httpx.Response(200, json={"grant":grant})
            if path.startswith("/internal/telegram/link/"):
                identity = int(path.rsplit("/",1)[1])
                return httpx.Response(200, json={"status":"LINKED" if identity in self.linked else "UNLINKED"})
        if path.startswith("/internal/mcp/credits"):
            self.assertEqual(tag, CREDIT_MCP_KEY)
            self.mcp_calls.append((path, body))
            if request.method == "POST":
                record = next((g for g in self.grants.values() if g[1] == body["grant"]), None)
                if not record:
                    return httpx.Response(410)
                form, grant = record
                if form["telegramUserId"] not in self.linked:
                    return httpx.Response(403)
                result = self.requests.setdefault(grant, {"reference":"CR-TEST-001","status":"PENDING",
                    "amount":form["amount"],"durationMonths":form["durationMonths"],
                    "channel":"TELEGRAM","telegramUserId":form["telegramUserId"]})
                return httpx.Response(201, json=result)
            identity = int(request.url.params["telegramUserId"])
            if identity not in self.linked:
                return httpx.Response(403)
            mine = [r for r in self.requests.values() if r["telegramUserId"] == identity]
            if path.rsplit("/",1)[1] != "credits":
                matches = [r for r in mine if r["reference"] == path.rsplit("/",1)[1]]
                return httpx.Response(200, json=matches[0]) if matches else httpx.Response(404)
            return httpx.Response(200, json=mine)
        self.fail("Unexpected offline route: " + path)

    async def get_offer(self, who=IDENTITY):
        for line in ("/credit", "12500,50", "24"):
            await self.bot.handle(message(line, who))
        choices = self.sent[-1]["reply_markup"]["inline_keyboard"][0]
        return tuple(item["callback_data"] for item in choices)

    async def test_protocol_rejects_anonymous_and_invalid_grants(self):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.asgi)) as client:
            denied = await client.post(MCP_URL, json={"jsonrpc":"2.0", "id":1, "method":"tools/list"})
            self.assertEqual(denied.status_code, 401)
            self.assertEqual((await client.get("http://mcp-server:8062/health")).status_code, 200)
        async with streamable_http_client(MCP_URL, http_client=self.int_client) as (rx, tx, _):
            async with ClientSession(rx, tx) as session:
                init = await session.initialize()
                self.assertEqual(init.serverInfo.name, "E-Bank Crédit")
                self.assertEqual({t.name for t in (await session.list_tools()).tools}, {
                    "submit_credit_request", "get_credit_request_status", "list_my_credit_requests"})
                invalid = await session.call_tool("submit_credit_request", {"grant":"x"*32})
                self.assertEqual(invalid.structuredContent["code"], "expired")
                self.assertFalse(invalid.structuredContent["ok"])
                tool_args = {"grant":"x"*32, "telegramUserId":123, "amount":500}
                invalid_schema = await session.call_tool("submit_credit_request", tool_args)
                self.assertEqual(invalid_schema.structuredContent["code"], "expired")
                # Undeclared extras never enter the backend submission body.
                self.assertEqual(self.mcp_calls[-1][1], {"grant": "x"*32})
        self.assertEqual(self.requests, {})

    async def test_confirm_once_and_status_real_protocol(self):
        yes, _ = await self.get_offer()
        self.assertEqual(self.grants, {})
        self.assertEqual(self.mcp_calls, [])
        await self.bot.handle(message("oui"))
        self.assertEqual(self.grants, {})
        await self.bot.handle(callback(yes, OTHER))
        self.assertEqual(self.grants, {})
        await self.bot.handle(callback(yes))
        await self.bot.handle(callback(yes))
        self.assertEqual(len(self.grants), 1)
        self.assertEqual(len(self.requests), 1)
        credit = next(iter(self.requests.values()))
        self.assertEqual(credit["amount"], "12500.50")
        self.assertEqual(credit["durationMonths"], 24)
        self.assertEqual(credit["channel"], "TELEGRAM")
        self.assertEqual(sum(path == "/internal/mcp/credits" and bool(body) for path,body in self.mcp_calls), 1)
        self.assertTrue(any("Demande enregistrée." in s["text"] and "CR-TEST-001" in s["text"] for s in self.sent))
        await self.bot.handle(message("/status"))
        self.assertIn("CR-TEST-001", self.sent[-1]["text"])
        await self.bot.handle(message("/status CR-TEST-001"))
        self.assertIn("En attente", self.sent[-1]["text"])
        self.linked.add(OTHER)
        await self.bot.handle(message("/status CR-TEST-001",OTHER))
        self.assertEqual(self.sent[-1]["text"], "Demande introuvable.")

    async def test_cancel_expiry_restart_and_group_never_submit(self):
        yes, no = await self.get_offer()
        await self.bot.handle(callback(no))
        await self.bot.handle(callback(yes))
        yes, _ = await self.get_offer()
        await self.bot.handle(message("/cancel"))
        await self.bot.handle(callback(yes))
        yes, _ = await self.get_offer()
        self.now += 301
        await self.bot.handle(callback(yes))
        yes, _ = await self.get_offer()
        self.ack_delay = 301
        await self.bot.handle(callback(yes))
        self.ack_delay = 0
        yes, _ = await self.get_offer()
        restarted = Bot(self.telegram, self.service, self.bot.mcp, now=lambda: self.now)
        await restarted.handle(callback(yes))
        await restarted.handle(message("/credit", kind="supergroup"))
        self.assertEqual(self.grants, {})
        self.assertEqual(self.mcp_calls, [])
        self.assertEqual(self.requests, {})

    async def test_link_uses_numeric_verified_private_sender_not_username(self):
        await self.bot.handle(message("/start short-lived-fixture", OTHER, chat_id=IDENTITY))
        self.assertIsNone(self.shown_code)
        await self.bot.handle(message("/start short-lived-fixture", OTHER))
        self.assertEqual(self.shown_code, OTHER)
        self.assertIn("617208", self.sent[-1]["text"])
        await self.bot.handle(message("/credit", OTHER))
        self.assertIn("n’est pas associé", self.sent[-1]["text"])
        await self.bot.handle(message("/start short-lived-fixture", OTHER))
        self.assertIn("expiré", self.sent[-1]["text"])
        self.assertEqual(self.grants, {})

    async def test_failed_confirmation_reply_retries_same_intent(self):
        yes, _ = await self.get_offer()
        self.fail_next_send = True
        delays = []
        async def delay(seconds):
            delays.append(seconds)
        offset = await process_updates(self.bot, [dict(callback(yes), update_id=7)], 7, sleep=delay)
        self.assertEqual(offset, 8)
        self.assertEqual(delays, [1])
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(len(self.grants), 1)
        self.assertIn("CR-TEST-001", self.sent[-1]["text"])
        self.assertNotIn(IDENTITY, self.bot.dialogues)

    async def test_failed_amount_reply_preserves_dialogue(self):
        await self.bot.handle(message("/credit"))
        self.fail_next_send = True
        async def delay(_):
            pass
        await process_updates(self.bot, [dict(message("12500,50"), update_id=8)], 8, sleep=delay)
        self.assertEqual(self.bot.dialogues[IDENTITY].phase, "duration")
        self.assertEqual(self.bot.dialogues[IDENTITY].amount, "12500.50")
        self.assertIn("durée", self.sent[-1]["text"])

    async def test_ordered_retry_and_bounded_poison_update(self):
        calls, delays = [], []
        class Handler:
            async def handle(self, update):
                calls.append(update["update_id"])
                if update["update_id"] == 10 or (update["update_id"] == 11 and calls.count(11) == 1):
                    raise RuntimeError("fixture failure")
        async def delay(seconds):
            delays.append(seconds)
        offset = await process_updates(Handler(), [
            {"update_id":12}, {"update_id":11}, {"update_id":10},
            {"update_id":12}, {"update_id":9}, {"update_id":"bad"}, None
        ], 10, sleep=delay)
        self.assertEqual(calls,[10,10,10,11,11,12])
        self.assertEqual(delays,[1,2,1])
        self.assertEqual(offset,13)

    async def test_polling_uses_native_bot_api_methods(self):
        updates = await self.telegram.updates(0)
        await self.bot.handle(updates[0])
        self.assertIn("/credit",self.sent[-1]["text"])


    async def test_mcp_streamable_http_over_real_loopback_socket(self):
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        app = module.create_app(bot_secret=PROTOCOL_KEY, credit_key=CREDIT_MCP_KEY,
                                credit_url=CREDIT_URL, transport=httpx.MockTransport(self.handle_http))
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error", access_log=False))
        task = asyncio.create_task(server.serve(sockets=[listener]))
        try:
            async with asyncio.timeout(5):
                while not server.started:
                    if task.done():
                        task.result()
                    await asyncio.sleep(0.01)
            url = f"http://127.0.0.1:{port}/mcp"
            async with httpx.AsyncClient(trust_env=False) as client:
                response = await client.post(url, json={"jsonrpc":"2.0", "id":1, "method":"initialize"})
                self.assertEqual(response.status_code, 401)
                client.headers["Authorization"] = "Bearer " + PROTOCOL_KEY
                async with streamable_http_client(url, http_client=client) as (rx, tx, _):
                    async with ClientSession(rx, tx) as session:
                        result = await session.initialize()
                        self.assertEqual(result.protocolVersion, "2025-11-25")
                        self.assertEqual(len((await session.list_tools()).tools), 3)
                        invocation = await session.call_tool(
                            "list_my_credit_requests", {"telegramUserId":IDENTITY})
                        self.assertEqual(invocation.structuredContent["data"], [])
                        self.assertTrue(invocation.structuredContent["ok"])
        finally:
            server.should_exit = True
            await asyncio.wait_for(task, 5)
            listener.close()


if __name__ == "__main__":
    unittest.main()
