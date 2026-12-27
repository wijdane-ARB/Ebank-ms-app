"""Normal-provider unified bot integration, entirely inside isolated Docker QA.

No Telegram API or polling; real bot state machine and actual Spring AI/Ollama/MCP.
Pass explicit fictional-write flag. Never prints reference, identity or credentials.
"""
import argparse
import json
import re
import sys
import time

from unified_bot_outage_qa import PROJECT, MIN_ID, MAX_ID, REF, require, docker, scoped, env, sql

AMOUNT = "4861.37"
MONTHS = 18
STAGE = "preflight"

INSIDE = r"""
import asyncio, json, os, re, sys
import httpx
from bot import AiAgent, Bot, PrivateCredit, CreditMcp, EXPIRED, CANCELLED

class Sink:
    def __init__(self): self.sent=[]
    async def send(self,who,text,keyboard=None): self.sent.append((who,text,keyboard))
    async def callback_ack(self,ignored): pass

class ObservedAgent(AiAgent):
    def __init__(self,*args):
        super().__init__(*args)
        self.responses=[]
    async def call(self,action,*args,**kwargs):
        result=await super().call(action,*args,**kwargs)
        self.responses.append((action,result))
        return result

async def main():
    d=json.load(sys.stdin)
    who,phase=d["identity"],d["phase"]
    assert 1000000000000<=who<=1004294967295
    assert os.getenv("TELEGRAM_BOT_TOKEN","")==""
    assert os.getenv("CREDIT_BASE_URL","http://credit-service:8058")=="http://credit-service:8058"
    assert os.getenv("MCP_URL","http://mcp-server:8062/mcp")=="http://mcp-server:8062/mcp"
    assert os.getenv("AI_AGENT_BASE_URL","http://ai-agent-service:8065")=="http://ai-agent-service:8065"
    key,secret,ai_key=[os.environ[k] for k in ("EBANK_BOT_KEY","MCP_BOT_SECRET","EBANK_AI_BOT_KEY")]
    assert len(set((key,secret,ai_key)))==3 and min(map(len,(key,secret,ai_key)))>=24
    sink=Sink()
    async with httpx.AsyncClient(trust_env=False) as credit_http,httpx.AsyncClient(
            trust_env=False,headers={"Authorization":"Bearer "+secret}) as protocol,httpx.AsyncClient(
            trust_env=False) as ai_http:
        credit=PrivateCredit(credit_http,"http://credit-service:8058",key)
        mcp=CreditMcp(protocol,"http://mcp-server:8062/mcp")
        agent=ObservedAgent(ai_http,"http://ai-agent-service:8065",ai_key)
        assert await credit.linked(who)
        bot=Bot(sink,credit,mcp,agent=agent)
        async def msg(text):
            await bot.handle({"message":{"text":text,"from":{"id":who,"is_bot":False},
                                         "chat":{"id":who,"type":"private"}}})
        async def cb(data):
            await bot.handle({"callback_query":{"id":"fictional","data":data,
                "from":{"id":who,"is_bot":False},"message":{"chat":{"id":who,"type":"private"}}}})
        await msg("Comment fonctionne une demande de credit ?")
        action,reply=agent.responses[-1]
        assert action=="chat" and reply["status"]=="OK" and reply.get("pending") is None
        assert sink.sent[-1][2] is None and reply["reply"]==sink.sent[-1][1]

        # Real natural-language half-year form; agent must negotiate actual
        # tool-backed preparation and return exact validated structured amount.
        await msg("Je veux un credit de "+d["amount"]+" DH sur un an et demi.")
        action,reply=agent.responses[-1]
        assert action=="chat" and reply["status"]=="NEEDS_CONFIRMATION"
        pending=reply["pending"]
        assert pending["amount"]==d["amount"] and pending["durationMonths"]==18
        assert d["amount"].replace(".",",") in sink.sent[-1][1] and "18 mois" in sink.sent[-1][1]
        keys=sink.sent[-1][2][0]
        assert [key["callback_data"][:3] for key in keys]==["ac:","ax:"]
        confirm,cancel=[key["callback_data"] for key in keys]

        n=len(agent.responses)
        await msg("oui")
        assert len(agent.responses)==n
        assert sink.sent[-1][2]==[keys]
        assert bot.ai_dialogues[who].pending.operation_id==pending["operationId"]
        if phase=="cancel":
            await cb(cancel)
            action,reply=agent.responses[-1]
            assert action=="cancel" and reply["status"]=="CANCELLED"
            assert sink.sent[-1][1]==CANCELLED
            await cb(confirm)
            assert sink.sent[-1][1]==EXPIRED and len(agent.responses)==n+1
            print(json.dumps({"cancelled":True}))
            return
        assert phase=="confirm"
        await cb(confirm)
        action,reply=agent.responses[-1]
        assert action=="confirm" and reply["status"]=="CONFIRMED"
        ref=reply["data"]["reference"]
        assert re.fullmatch(r"CR-[0-9A-F-]{36}",ref) and ref in sink.sent[-1][1]
        await cb(confirm)
        assert sink.sent[-1][1]==EXPIRED and len(agent.responses)==n+1
        await msg("/status "+ref)
        assert ref in sink.sent[-1][1] and len(agent.responses)==n+1
        actual=await mcp.call("get_credit_request_status",{"telegramUserId":who,"reference":ref})
        assert actual["reference"]==ref and actual["channel"]=="TELEGRAM" and actual["status"]=="PENDING"
        # The same owner and reference through conversational mode must be
        # retrievable; report exact conversational status separately.
        await msg("Quel est le statut du credit "+ref+" ?")
        action,reply=agent.responses[-1]
        ai_status_ok=action=="chat" and reply["status"]=="OK" and ref in sink.sent[-1][1]
        print(json.dumps({"reference":ref,"ai_status_ok":ai_status_ok}))

try:
    asyncio.run(main())
except Exception:
    sys.exit(1)
"""


def main():
    global STAGE
    parser=argparse.ArgumentParser()
    parser.add_argument("--confirm-fictional-qa-write",action="store_true")
    require(parser.parse_args().confirm_fictional_qa_write)
    bot,bmeta=scoped("telegram-bot")
    pg,pmeta=scoped("postgres")
    _,agent=scoped("ai-agent-service")
    scoped("mcp-server")
    scoped("credit-service")
    _,angular=scoped("angular")
    _,keycloak=scoped("keycloak")
    require(bmeta["Config"]["Image"]=="ebank-telegram-spring-ai-qa:20261227")
    require(agent["Config"]["Image"]=="ebank-agent-spring-ai-qa:20261227")
    require(env(bmeta).get("TELEGRAM_BOT_TOKEN")=="")
    require(set(bmeta["NetworkSettings"]["Networks"])=={PROJECT+"_mcp-plane"})
    ae=env(agent)
    require(ae.get("EBANK_AI_PROVIDER")=="ollama" and
            ae.get("EBANK_OLLAMA_URL")=="http://host.docker.internal:11434" and
            ae.get("EBANK_AI_EXTERNAL_AUTHORIZED")=="false" and
            not ae.get("EBANK_OPENAI_KEY"))
    for meta,expected in ((angular,"14500"),(keycloak,"28500")):
        bindings=[binding for entry in meta["NetworkSettings"]["Ports"].values()
                  for binding in (entry or [])]
        require(bindings and all(b["HostIp"]=="127.0.0.1" and b["HostPort"]==expected for b in bindings))
    require(any(m.get("Type")=="volume" for m in pmeta["Mounts"]))
    require(all(m.get("Name","").startswith(PROJECT+"_") for m in pmeta["Mounts"] if m.get("Type")=="volume"))
    print("PASS exact isolated QA, blank token and local Ollama configuration",flush=True)

    STAGE="fictional fixture"
    selected=sql(pg,f"""SELECT DISTINCT l.telegram_user_id FROM telegram_links l
      JOIN credit_requests c ON c.owner_key=l.owner_key
      WHERE l.telegram_user_id BETWEEN {MIN_ID} AND {MAX_ID}
      AND c.channel='TELEGRAM' AND c.amount=875.40 AND c.duration_months=6
      ORDER BY l.telegram_user_id LIMIT 1""")
    require(re.fullmatch(r"[0-9]+",selected))
    who=int(selected)
    require(MIN_ID<=who<=MAX_ID)
    where=f"channel='TELEGRAM' AND amount={AMOUNT} AND duration_months={MONTHS}"
    require(sql(pg,f"SELECT count(*) FROM credit_requests WHERE {where}")=="0")
    print("PASS reserved synthetic linked identity and zero matching credits",flush=True)

    def phase(name):
        payload=json.dumps({"identity":who,"phase":name,"amount":AMOUNT,"months":MONTHS})
        raw=docker(["exec","-i",bot,"python","-c",INSIDE],stdin=payload,timeout=360)
        return json.loads(raw)
    STAGE="AI information, half-year draft, text consent and cancellation"
    require(phase("cancel")=={"cancelled":True})
    require(sql(pg,f"SELECT count(*) FROM credit_requests WHERE {where}")=="0")
    print("PASS informational no draft, actual 18-month AI draft, typed oui no consent, cancellation and stale callback zero credits",flush=True)
    STAGE="AI confirmation, replay and classic status"
    result=phase("confirm")
    ref=result["reference"]
    require(isinstance(ref,str) and REF.fullmatch(ref))
    require(sql(pg,f"SELECT count(*) FROM credit_requests WHERE {where}")=="1")
    require(sql(pg,f"""SELECT count(*) FROM credit_requests c
      JOIN telegram_links l ON c.owner_key=l.owner_key WHERE c.reference='{ref}'
      AND l.telegram_user_id={who} AND c.channel='TELEGRAM' AND c.amount={AMOUNT}
      AND c.duration_months={MONTHS} AND c.status='PENDING'""")=="1")
    print("PASS explicit AI button confirmation, replay rejected, actual legacy MCP status and one owner-scoped credit",flush=True)
    print(("PASS" if result["ai_status_ok"] else "OPEN")+" conversational status on same credit reference",flush=True)

    STAGE="creation outbox publication"
    deadline=time.monotonic()+90
    while time.monotonic()<deadline:
        if sql(pg,f"""SELECT count(*) FROM credit_outbox
           WHERE reference='{ref}' AND event_type='CREDIT_CREATED' AND published_at IS NOT NULL""")=="1":
            break
        time.sleep(2)
    else:
        require(False)
    require(sql(pg,f"SELECT count(*) FROM credit_outbox WHERE reference='{ref}'")=="1")
    print("PASS one creation event published; no external Telegram contact",flush=True)


if __name__=="__main__":
    try:
        main()
    except Exception:
        print("FAIL "+STAGE+"; no private data printed",file=sys.stderr)
        sys.exit(1)
