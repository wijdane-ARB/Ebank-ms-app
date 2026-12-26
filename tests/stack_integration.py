"""Tests d'intégration du laboratoire local. Crée deux demandes fictives."""
import argparse
import asyncio
import base64
import hashlib
import os
import secrets
import uuid
from html.parser import HTMLParser
from urllib.parse import parse_qs, urljoin, urlparse

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

def loopback_origin(name, default=None):
    value = os.getenv(name, default)
    if not value:
        raise SystemExit(f"Explicit disposable lab URL required: {name}")
    parsed = urlparse(value)
    if (parsed.scheme != "http" or parsed.hostname not in ("localhost", "127.0.0.1")
            or parsed.path not in ("", "/") or parsed.username or parsed.password
            or parsed.query or parsed.fragment or not parsed.port):
        raise SystemExit(f"Only a loopback HTTP origin is allowed: {name}")
    return value.rstrip("/")


# This legacy native-lab test needs explicit local internal ports for MCP and credit.
# Do not expose internal services in the final hardened Docker deployment for this test.
WEB = loopback_origin("EBANK_QA_BASE", "http://localhost:4200")
KC_ORIGIN = loopback_origin("EBANK_QA_KEYCLOAK", "http://localhost:28090")
KC = KC_ORIGIN + "/realms/ebank-realm/protocol/openid-connect"
GATEWAY = WEB
CREDIT = loopback_origin("EBANK_QA_CREDIT")
MCP = loopback_origin("EBANK_QA_MCP") + "/mcp"
REDIRECT = WEB + "/"


class LoginForm(HTMLParser):
    action = ""
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "form" and attrs.get("id") == "kc-form-login":
            self.action = attrs["action"]


def password_token(name):
    """Mimique un utilisateur local, via le flux normal code + PKCE de la SPA."""
    verifier = secrets.token_urlsafe(53)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    state = secrets.token_urlsafe(18)
    with httpx.Client(trust_env=False, timeout=10) as http:
        auth = http.get(KC + "/auth", params={"client_id": "ebank-angular", "response_type": "code",
            "redirect_uri": REDIRECT, "scope": "openid", "state": state,
            "code_challenge_method": "S256", "code_challenge": challenge})
        form = LoginForm()
        form.feed(auth.text)
        assert auth.status_code == 200 and form.action, "formulaire Keycloak absent"
        url = urljoin(KC, form.action)
        assert urlparse(url).scheme == urlparse(KC_ORIGIN).scheme and urlparse(url).netloc == urlparse(KC_ORIGIN).netloc, "action du formulaire non locale"
        # Match browser treatment of Secure cookies on literal localhost.
        # Reapply only cookies returned by this verified local endpoint, to itself.
        cookies = "; ".join(c.name + "=" + c.value for c in http.cookies.jar)
        assert cookies, "le serveur n’a pas émis de cookie de connexion"
        auth = http.post(url, headers={"Cookie": cookies}, data={
            "username":name,"password":os.environ[f"EBANK_{name.upper()}_PASSWORD"]})
        assert auth.status_code in (302, 303), f"login démo {name} refusé ({auth.status_code})"
        location = urlparse(auth.headers["location"])
        assert location.scheme == urlparse(WEB).scheme and location.netloc == urlparse(WEB).netloc, "redirection de démo incorrecte"
        result = parse_qs(location.query)
        assert result["state"] == [state] and len(result["code"]) == 1
        token = http.post(KC + "/token", data={"client_id":"ebank-angular","grant_type":"authorization_code",
            "code":result["code"][0], "redirect_uri":REDIRECT, "code_verifier":verifier})
        assert token.status_code == 200, "échange code PKCE refusé"
        return token.json()["access_token"]


def request(http, path, expected, *, token=None, json=None, key=None, intent=None, verb="GET", base=GATEWAY):
    headers = {}
    if token:
        headers["Authorization"] = "Bearer " + token
    if key:
        headers["X-Ebank-Service-Key"] = key
    if intent:
        headers["Idempotency-Key"] = intent
    response = http.request(verb, base + path, headers=headers, json=json)
    assert response.status_code == expected, f"{verb} {path.split('?')[0]} : HTTP {response.status_code} (attendu {expected})"
    return response.json() if response.content and 200 <= expected < 300 else None


async def mcp(http, grant, tg):
    r = http.post(MCP, json={})
    assert r.status_code == 401, "MCP doit refuser les accès sans clé"
    async with httpx.AsyncClient(headers={"Authorization": "Bearer "+os.environ["MCP_BOT_SECRET"]},
                                 timeout=15, trust_env=False) as client:
        async with streamable_http_client(MCP, http_client=client) as (read, write, _):
            async with ClientSession(read, write) as session:
                protocol = (await session.initialize()).protocolVersion
                names = {tool.name for tool in (await session.list_tools()).tools}
                assert names == {"submit_credit_request", "get_credit_request_status", "list_my_credit_requests"}
                first = (await session.call_tool("submit_credit_request", {"grant": grant})).structuredContent
                repeat = (await session.call_tool("submit_credit_request", {"grant": grant})).structuredContent
                assert first["ok"] and repeat["ok"]
                ref = first["data"]["reference"]
                assert repeat["data"]["reference"] == ref and first["data"]["channel"] == "TELEGRAM"
                result = (await session.call_tool("get_credit_request_status",{"reference":ref,"telegramUserId":tg})).structuredContent
                assert result["ok"] and result["data"]["reference"] == ref
                result = (await session.call_tool("list_my_credit_requests",{"telegramUserId":tg})).structuredContent
                assert result["ok"] and sum(r["reference"] == ref for r in result["data"]) == 1
                print(f"OK MCP {protocol} : découverte, envoi réel au service crédit, lecture et rejeu idempotent")
                return ref


def run(http, previous=None):
    amal, samir, advisor = [password_token(u) for u in ("amal","samir","conseiller")]
    if previous:
        prior = request(http, "/api/credits/" + previous, 200, token=amal)
        assert prior["status"] == "ACCEPTED" and prior["decisionReason"] == "Dossier de démonstration complet"
        print("OK après redémarrage : référence, acceptation et motif restaurés depuis PostgreSQL")
        return
    me = request(http, "/api/customers/me", 200, token=amal)
    other = request(http, "/api/customers/me", 200, token=samir)
    assert me["id"] != other["id"]
    accounts = request(http, "/accounts", 200, token=amal)
    assert accounts and {a["customerId"] for a in accounts} == {me["id"]}
    request(http, f"/customers/{other['id']}", 404, token=amal)
    request(http, f"/accounts/customer/{other['id']}", 404, token=amal)
    request(http, "/api/credits", 401)
    request(http, "/api/advisor/credits", 403, token=amal)
    request(http, "/api/credits", 403, token=advisor)
    request(http, "/internal/mcp/credits", 403, token=amal)
    print("OK PKCE, Eureka/Gateway, clients/comptes et séparation des droits")
    intent = uuid.uuid4().hex
    draft = {"amount":"2000.15","durationMonths":12}
    before = request(http, "/api/credits", 200, token=amal)
    first = request(http, "/api/credits", 201, token=amal, verb="POST", json=draft, intent=intent)
    duplicate = request(http, "/api/credits", 201, token=amal, verb="POST", json=draft, intent=intent)
    assert first["id"] == duplicate["id"] and first["status"] == "PENDING" and first["channel"] == "ANGULAR"
    request(http, "/api/credits/" + first["reference"], 404, token=samir)
    print("OK demande Angular persistée, répétition sans doublon et consultation isolée")
    request(http, "/api/telegram/link", 204, token=amal, verb="DELETE")
    link = request(http, "/api/telegram/link", 201, token=amal, verb="POST")
    challenge = parse_qs(urlparse(link["deepLink"]).query)["start"][0]
    telegram_id = 1_000_000_000_000 + secrets.randbelow(1_000_000_000_000)
    bot_key = os.environ["EBANK_BOT_KEY"]
    redeemed = request(http, "/internal/telegram/link/redeem", 200, base=CREDIT, key=bot_key, verb="POST",
                        json={"telegramUserId":telegram_id,"token":challenge})
    linked = request(http, "/api/telegram/link/confirm", 200, token=amal, verb="POST", json={"code":redeemed["code"]})
    assert linked["status"] == "LINKED" and linked["telegramUserId"] == telegram_id
    assert len(request(http, "/api/credits", 200, token=amal)) == len(before) + 1
    data = request(http, "/internal/telegram/grants", 200, base=CREDIT, key=bot_key, verb="POST",
                   json={"telegramUserId":telegram_id,"amount":"1250.80","durationMonths":24,"intentId":uuid.uuid4().hex})
    second_ref = asyncio.run(mcp(http, data["grant"], telegram_id))
    history = request(http, "/api/credits", 200, token=amal)
    assert len(history) == len(before) + 2
    assert {x["channel"] for x in history} == {"ANGULAR", "TELEGRAM"}
    second = next(x for x in history if x["reference"] == second_ref)
    print("OK association en deux étapes et historique client commun aux deux canaux")
    decision = f"/api/advisor/credits/{first['id']}/decision"
    request(http, decision, 400, token=advisor, verb="POST", json={"status":"ACCEPTED","reason":""})
    accepted = request(http, decision, 200, token=advisor, verb="POST",
                        json={"status":"ACCEPTED","reason":"Dossier de démonstration complet"})
    request(http, decision, 409, token=advisor, verb="POST", json={"status":"REJECTED","reason":"Deuxième décision"})
    denied = request(http, f"/api/advisor/credits/{second['id']}/decision", 200, token=advisor, verb="POST",
                      json={"status":"REJECTED","reason":"Budget de démonstration dépassé"})
    assert (accepted["status"], denied["status"]) == ("ACCEPTED", "REJECTED")
    stats = request(http, "/api/advisor/stats", 200, token=advisor)
    assert stats["accepted"] >= 1 and stats["rejected"] >= 1 and stats["averageProcessingSeconds"] >= 0
    empty = request(http, "/api/advisor/stats?startDate=2001-01-01&endDate=2001-01-02", 200, token=advisor)
    assert not empty["pending"] and not empty["accepted"] and not empty["rejected"] and empty["averageProcessingSeconds"] is None
    request(http, "/api/telegram/link", 204, token=amal, verb="DELETE")
    print("OK acceptation et refus, motif obligatoire, décision finale, statistiques et filtre")
    print("RÉFÉRENCE DE DÉMONSTRATION :", first["reference"])


if __name__ == "__main__":
    if os.getenv("EBANK_QA_DEMO") != "true" or not __debug__:
        raise SystemExit("Réservé au laboratoire (EBANK_QA_DEMO=true et Python sans -O).")
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-persistence")
    with httpx.Client(trust_env=False,timeout=15) as http:
        run(http,parser.parse_args().verify_persistence)
