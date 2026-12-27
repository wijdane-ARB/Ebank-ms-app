"""Internal-only Docker QA of unified bot while Ollama is intentionally unavailable.

Requires the existing disposable onboarding fixture and QA-only outage config.
No Telegram API, polling, external account or credential output.
"""
import argparse
import json
import re
import subprocess
import sys
import time

PROJECT = "ebank-spring-ai-qa"
AMOUNT = "4857.36"
MONTHS = 8
MIN_ID = 1_000_000_000_000
MAX_ID = 1_004_294_967_295
REF = re.compile(r"CR-[0-9A-F-]{36}")
STAGE = "preflight"


def require(ok):
    if not ok:
        raise RuntimeError("QA assertion failed")


def docker(args, *, stdin=None, timeout=120):
    result = subprocess.run(["docker", *args], input=stdin, capture_output=True,
                            encoding="utf-8", timeout=timeout)
    require(result.returncode == 0)
    return result.stdout.strip()


def scoped(service):
    ids = docker(["ps", "-q", "--filter", f"label=com.docker.compose.project={PROJECT}",
                  "--filter", f"label=com.docker.compose.service={service}"]).splitlines()
    require(len(ids) == 1)
    meta = json.loads(docker(["inspect", ids[0]]))[0]
    labels = meta["Config"]["Labels"]
    require(labels["com.docker.compose.project"] == PROJECT and
            labels["com.docker.compose.service"] == service and meta["State"]["Running"])
    return ids[0], meta


def env(meta):
    return dict(v.split("=", 1) for v in meta["Config"]["Env"])


def sql(pg, query):
    return docker(["exec", pg, "psql", "-U", "ebank_credit", "-d", "ebank_credit",
                   "-At", "-v", "ON_ERROR_STOP=1", "-c", query])


# This code runs only via docker exec of the verified QA bot; its transport and
# credentials are the real service classes, but TelegramApi is never instantiated.
INSIDE = r"""
import asyncio, json, os, re, sys
import httpx
from bot import AiAgent, Bot, PrivateCredit, CreditMcp, EXPIRED, CANCELLED

class Sink:
    def __init__(self): self.sent = []
    async def send(self, who, text, keyboard=None): self.sent.append((who,text,keyboard))
    async def callback_ack(self, ignored): pass

class ObservedAgent(AiAgent):
    def __init__(self, *args):
        super().__init__(*args)
        self.statuses = []
    async def call(self, *args, **kwargs):
        result = await super().call(*args, **kwargs)
        self.statuses.append(result.get("status"))
        return result

async def main():
    d = json.load(sys.stdin)
    who, phase = d["identity"], d["phase"]
    assert 1000000000000 <= who <= 1004294967295
    assert os.getenv("TELEGRAM_BOT_TOKEN", "") == ""
    assert os.getenv("CREDIT_BASE_URL", "http://credit-service:8058") == "http://credit-service:8058"
    assert os.getenv("MCP_URL", "http://mcp-server:8062/mcp") == "http://mcp-server:8062/mcp"
    assert os.getenv("AI_AGENT_BASE_URL", "http://ai-agent-service:8065") == "http://ai-agent-service:8065"
    key, secret, ai_key = [os.environ[k] for k in ("EBANK_BOT_KEY", "MCP_BOT_SECRET", "EBANK_AI_BOT_KEY")]
    assert len(set([key, secret, ai_key])) == 3 and min(map(len, (key,secret,ai_key))) >= 24
    sink = Sink()
    async with httpx.AsyncClient(trust_env=False) as credit_http, httpx.AsyncClient(
            trust_env=False, headers={"Authorization": "Bearer "+secret}) as protocol, httpx.AsyncClient(
            trust_env=False) as ai_http:
        credit = PrivateCredit(credit_http,"http://credit-service:8058",key)
        mcp = CreditMcp(protocol,"http://mcp-server:8062/mcp")
        agent = ObservedAgent(ai_http,"http://ai-agent-service:8065",ai_key)
        assert await credit.linked(who)
        bot = Bot(sink,credit,mcp,agent=agent)
        async def msg(text):
            await bot.handle({"message":{"text":text,"from":{"id":who,"is_bot":False},
                                         "chat":{"id":who,"type":"private"}}})
        async def cb(data):
            await bot.handle({"callback_query":{"id":"fictional","data":data,
                "from":{"id":who,"is_bot":False},"message":{"chat":{"id":who,"type":"private"}}}})
        await msg("mes demandes de credit")
        assert agent.statuses == ["OFFLINE"] and sink.sent[-1][2] is None
        await msg("/status")
        assert len(agent.statuses) == 1 and "CR-" in sink.sent[-1][1]
        await msg("/credit")
        await msg(d["amount"])
        await msg(str(d["months"]))
        keys=sink.sent[-1][2][0]
        assert [x["callback_data"][:2] for x in keys] == ["c:", "x:"]
        confirm=keys[0]["callback_data"]
        assert d["amount"].replace(".",",") in sink.sent[-1][1]
        await msg("oui")
        assert len(agent.statuses)==1
        if phase=="cancel":
            await msg("/cancel")
            assert sink.sent[-1][1] == CANCELLED
            await cb(confirm)
            assert sink.sent[-1][1] == EXPIRED
            print(json.dumps({"cancelled":True}))
            return
        assert phase=="confirm"
        await cb(confirm)
        result=sink.sent[-1][1]
        match=re.search(r"CR-[0-9A-F-]{36}",result)
        assert match is not None
        ref=match.group(0)
        await cb(confirm)
        assert sink.sent[-1][1] == EXPIRED
        await msg("/status "+ref)
        assert ref in sink.sent[-1][1]
        data=await mcp.call("get_credit_request_status",{"telegramUserId":who,"reference":ref})
        assert data["reference"]==ref and data["channel"]=="TELEGRAM" and data["status"]=="PENDING"
        assert len(agent.statuses)==1
        print(json.dumps({"reference":ref}))

try:
    asyncio.run(main())
except Exception:
    # Host captures entire output privately, no exception or identifiers logged.
    sys.exit(1)
"""


def main():
    global STAGE
    parser = argparse.ArgumentParser()
    parser.add_argument("--confirm-fictional-qa-write", action="store_true")
    require(parser.parse_args().confirm_fictional_qa_write)
    bot, bot_meta = scoped("telegram-bot")
    pg, pg_meta = scoped("postgres")
    _, agent = scoped("ai-agent-service")
    _, _ = scoped("mcp-server")
    _, _ = scoped("credit-service")
    _, angular = scoped("angular")
    _, keycloak = scoped("keycloak")
    require(bot_meta["Config"]["Image"] == "ebank-telegram-spring-ai-qa:20261227")
    require(agent["Config"]["Image"] == "ebank-agent-spring-ai-qa:20261227")
    require(env(bot_meta).get("TELEGRAM_BOT_TOKEN") == "")
    require(set(bot_meta["NetworkSettings"]["Networks"]) == {PROJECT+"_mcp-plane"})
    agent_env = env(agent)
    require(agent_env.get("EBANK_AI_PROVIDER") == "ollama" and
            agent_env.get("EBANK_OLLAMA_URL") == "http://host.docker.internal:11999" and
            agent_env.get("EBANK_AI_EXTERNAL_AUTHORIZED") == "false" and
            not agent_env.get("EBANK_OPENAI_KEY"))
    for meta, expected in ((angular,"14500"),(keycloak,"28500")):
        port_bindings = [binding for bindings in meta["NetworkSettings"]["Ports"].values()
                         for binding in (bindings or [])]
        require(port_bindings and all(b["HostIp"]=="127.0.0.1" and b["HostPort"]==expected
                                      for b in port_bindings))
    require(any(m.get("Type")=="volume" for m in pg_meta["Mounts"]))
    require(all(m.get("Name","").startswith(PROJECT+"_") for m in pg_meta["Mounts"]
                if m.get("Type")=="volume"))
    print("PASS exact isolated QA, blank token, scoped fictional PostgreSQL and unreachable Ollama",flush=True)

    STAGE = "fictional fixture selection"
    # Only prior onboarding synthetic identities with the known 875.40/6m
    # Telegram fixture, never an actual account associated by the user.
    values = sql(pg, f"""SELECT DISTINCT l.telegram_user_id FROM telegram_links l
      JOIN credit_requests c ON c.owner_key=l.owner_key
      WHERE l.telegram_user_id BETWEEN {MIN_ID} AND {MAX_ID}
      AND c.channel='TELEGRAM' AND c.amount=875.40 AND c.duration_months=6
      ORDER BY l.telegram_user_id LIMIT 1""")
    require(re.fullmatch(r"[0-9]+", values))
    who = int(values)
    require(MIN_ID <= who <= MAX_ID)
    where = f"channel='TELEGRAM' AND amount={AMOUNT} AND duration_months={MONTHS}"
    require(sql(pg, f"SELECT count(*) FROM credit_requests WHERE {where}") == "0")
    print("PASS eligible fictional linked onboarding fixture and zero matching requests",flush=True)

    STAGE = "outage and cancel"
    def phase(name):
        payload = json.dumps({"identity":who,"phase":name,"amount":AMOUNT,"months":MONTHS})
        answer = docker(["exec","-i",bot,"python","-c",INSIDE],stdin=payload,timeout=180)
        return json.loads(answer)
    require(phase("cancel") == {"cancelled": True})
    require(sql(pg, f"SELECT count(*) FROM credit_requests WHERE {where}") == "0")
    print("PASS real OFFLINE reply, classic /status and /cancel, stale button rejected, zero credit rows",flush=True)

    STAGE = "classic confirm and replay"
    result = phase("confirm")
    ref=result["reference"]
    require(isinstance(ref,str) and REF.fullmatch(ref))
    require(sql(pg, f"SELECT count(*) FROM credit_requests WHERE {where}") == "1")
    require(sql(pg, f"""SELECT count(*) FROM credit_requests c
      JOIN telegram_links l ON c.owner_key=l.owner_key WHERE c.reference='{ref}'
      AND l.telegram_user_id={who} AND c.{where} AND c.status='PENDING'""") == "1")
    print("PASS classic explicit consent, replay rejected, real MCP status, one owner-scoped Telegram credit",flush=True)

    STAGE = "Kafka durable outbox publication"
    deadline=time.monotonic()+90
    while time.monotonic()<deadline:
        if sql(pg, f"""SELECT COUNT(*) FROM credit_outbox
          WHERE reference='{ref}' AND event_type='CREDIT_CREATED' AND published_at IS NOT NULL""")=="1":
            break
        time.sleep(2)
    else:
        require(False)
    require(sql(pg,f"SELECT count(*) FROM credit_outbox WHERE reference='{ref}'")=="1")
    print("PASS single creation event published in durable outbox; no external Telegram request",flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("FAIL "+STAGE+"; no private data printed",file=sys.stderr)
        sys.exit(1)
