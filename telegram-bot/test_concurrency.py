"""Offline regressions for concurrent polling, ordering and bounded AI capacity."""

import asyncio
import json
import unittest

import httpx

from bot import (AI_UNAVAILABLE, MAX_AI_CHAT_REQUESTS, AiAgent, Bot,
                 UpdateDispatcher, poll_updates, update_identity)
from test_ai_integration import (AI_KEY, BASE, WHO, OTHER, FakeCredit,
                                 FakeMcp, FakeTelegram, message)


def update(identifier, sender, text):
    return dict(message(text, sender), update_id=identifier)


async def eventually(condition, timeout=5):
    async def watch():
        while not condition():
            await asyncio.sleep(0.005)
    await asyncio.wait_for(watch(), timeout)


class GateBot:
    def __init__(self):
        self.release = asyncio.Event()
        self.started = asyncio.Event()
        self.other_done = asyncio.Event()
        self.trace = []
        self.running = set()
        self.peak = 0

    async def handle(self, event):
        sender = update_identity(event)
        uid = event["update_id"]
        text = event["message"]["text"]
        assert sender not in self.running, "Same user's updates ran concurrently"
        self.running.add(sender)
        self.peak = max(self.peak, len(self.running))
        self.trace.append((uid, "start"))
        try:
            if text == "slow":
                self.started.set()
                await self.release.wait()
            self.trace.append((uid, "done"))
            if sender == OTHER:
                self.other_done.set()
        finally:
            self.running.remove(sender)


class DispatcherTests(unittest.IsolatedAsyncioTestCase):
    async def test_fifo_dedup_prefix_ack_and_parallel_other_user(self):
        bot = GateBot()
        dispatcher = UpdateDispatcher(bot, offset=11, max_pending=6, max_workers=2)
        self.addAsyncCleanup(dispatcher.close)
        batch = [update(13, OTHER, "/status"), update(12, WHO, "/cancel"),
                 update(11, WHO, "slow")]
        self.assertEqual(dispatcher.offer(batch), 3)
        await asyncio.wait_for(bot.started.wait(), 5)
        await asyncio.wait_for(bot.other_done.wait(), 5)
        self.assertEqual(dispatcher.offer(batch), 0)
        self.assertEqual(dispatcher.offset, 11)
        self.assertEqual(dispatcher.pending, {11:False, 12:False, 13:True})
        self.assertEqual(bot.trace.count((13, "done")), 1)
        self.assertNotIn((12, "start"), bot.trace)
        self.assertEqual(bot.peak, 2)
        bot.release.set()
        await asyncio.wait_for(dispatcher.wait_idle(), 5)
        self.assertEqual(dispatcher.offset, 14)
        self.assertLess(bot.trace.index((11, "done")), bot.trace.index((12, "start")))
        self.assertEqual(dispatcher.offer(batch), 0)
        self.assertEqual(dispatcher.pending, {})

    async def test_polling_continues_for_later_arrivals_until_prefix_finishes(self):
        bot = GateBot()
        dispatcher = UpdateDispatcher(bot, offset=21, max_pending=6, max_workers=2)
        ack_seen = asyncio.Event()
        blocked_fetch = asyncio.Event()
        a = update(21, WHO, "slow")
        b = update(22, OTHER, "/status")

        class Telegram:
            def __init__(self):
                self.offsets = []
                self.polls = 0
            async def updates(self, offset):
                self.polls += 1
                assert self.polls == 1, "Multiple concurrent polling requests"
                self.offsets.append(offset)
                try:
                    if len(self.offsets) == 1:
                        return [a]
                    if len(self.offsets) == 2:
                        await bot.started.wait()
                        return [a, b]
                    if offset >= 23:
                        ack_seen.set()
                        await blocked_fetch.wait()
                        return []
                    return [a, b]
                finally:
                    self.polls -= 1

        telegram = Telegram()
        async def quick_sleep(_):
            await asyncio.sleep(0.005)
        task = asyncio.create_task(poll_updates(telegram, dispatcher, sleep=quick_sleep))
        try:
            await asyncio.wait_for(bot.other_done.wait(), 5)
            self.assertFalse(ack_seen.is_set())
            self.assertEqual(dispatcher.offset, 21)
            self.assertFalse(bot.release.is_set())
            self.assertGreaterEqual(len(telegram.offsets), 2)
            bot.release.set()
            await asyncio.wait_for(ack_seen.wait(), 5)
            self.assertEqual(bot.trace.count((21,"start")), 1)
            self.assertEqual(bot.trace.count((22,"start")), 1)
            self.assertEqual(dispatcher.offset, 23)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def test_bounded_capacity_and_shutdown_does_not_ack_unfinished(self):
        bot = GateBot()
        dispatcher = UpdateDispatcher(bot, offset=31, max_pending=3, max_workers=2)
        self.addAsyncCleanup(dispatcher.close)
        batch = [update(31, WHO, "slow"), update(32, WHO, "/status"),
                 update(33, OTHER, "/status"), update(34, OTHER+1, "/credit")]
        self.assertEqual(dispatcher.offer(batch), 3)
        await asyncio.wait_for(bot.other_done.wait(), 5)
        self.assertTrue(dispatcher.full)
        self.assertEqual(len(dispatcher.pending), 3)
        self.assertLessEqual(dispatcher.active_count, 2)
        self.assertEqual(dispatcher.offer(batch), 0)
        waiter = asyncio.create_task(dispatcher.wait_for_capacity())
        await asyncio.sleep(0.02)
        self.assertFalse(waiter.done())
        await dispatcher.close()
        await asyncio.wait_for(waiter, 5)
        self.assertEqual(dispatcher.offset, 31)
        self.assertNotIn((32,"start"), bot.trace)
        self.assertNotIn((34,"start"), bot.trace)


class ConcurrentBotTests(unittest.IsolatedAsyncioTestCase):
    async def test_slow_ai_capacity_fails_fast_and_legacy_routes_remain_live(self):
        gate = asyncio.Event()
        all_slow_started = asyncio.Event()
        ai_active = 0
        ai_peak = 0
        agent_requests = []

        async def agent_http(request):
            nonlocal ai_active, ai_peak
            self.assertEqual(request.headers["X-Ebank-AI-Bot-Key"], AI_KEY)
            body = json.loads(request.content)
            agent_requests.append(body)
            self.assertEqual(request.url.path, "/internal/ai/telegram/chat")
            ai_active += 1
            ai_peak = max(ai_peak, ai_active)
            if ai_active == MAX_AI_CHAT_REQUESTS:
                all_slow_started.set()
            try:
                await gate.wait()
                return httpx.Response(200, json={
                    "sessionId":body["sessionId"], "reply":"Réponse fictive."
                })
            finally:
                ai_active -= 1

        client = httpx.AsyncClient(transport=httpx.MockTransport(agent_http))
        self.addAsyncCleanup(client.aclose)
        telegram, credit, mcp = FakeTelegram(), FakeCredit(), FakeMcp()
        slow_users = [WHO+i for i in range(MAX_AI_CHAT_REQUESTS)]
        overflow_user = WHO+10
        credit.identities = set(slow_users+[overflow_user, OTHER])
        real_bot = Bot(telegram, credit, mcp, agent=AiAgent(client, BASE, AI_KEY))
        dispatcher = UpdateDispatcher(real_bot)
        self.addAsyncCleanup(dispatcher.close)
        initial = [update(i+1, who, "mes crédits") for i,who in enumerate(slow_users)]
        self.assertEqual(dispatcher.offer(initial), MAX_AI_CHAT_REQUESTS)
        await asyncio.wait_for(all_slow_started.wait(), 5)
        self.assertEqual(ai_peak, MAX_AI_CHAT_REQUESTS)
        # Distinct user /status and /credit must finish before inference resumes.
        # An overloaded new AI chat is declined promptly instead of occupying
        # another worker. A same-user next command stays queued until its turn.
        nxt = MAX_AI_CHAT_REQUESTS+1
        dispatcher.offer([update(nxt, overflow_user, "mes crédits"),
                          update(nxt+1, OTHER, "/status"),
                          update(nxt+2, OTHER, "/credit"),
                          update(nxt+3, slow_users[0], "/cancel")])
        await eventually(lambda: len(telegram.sent) >= 3)
        self.assertFalse(gate.is_set())
        self.assertEqual(len(agent_requests), MAX_AI_CHAT_REQUESTS)
        self.assertIn((overflow_user, AI_UNAVAILABLE, None), telegram.sent)
        self.assertIn(("list_my_credit_requests", {"telegramUserId":OTHER}), mcp.calls)
        self.assertTrue(real_bot.dialogues.get(OTHER))
        self.assertFalse(any(who == slow_users[0] for who,_,_ in telegram.sent))
        self.assertEqual(dispatcher.offset, 0)
        gate.set()
        await asyncio.wait_for(dispatcher.wait_idle(), 5)
        self.assertEqual(dispatcher.offset, nxt+4)
        self.assertEqual(ai_active, 0)
        self.assertNotIn(slow_users[0], real_bot.ai_dialogues)
        self.assertTrue(real_bot.dialogues.get(OTHER))


if __name__ == "__main__":
    unittest.main()
