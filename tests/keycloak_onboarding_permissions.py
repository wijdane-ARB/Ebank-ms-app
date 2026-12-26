"""Negative live permission checks against the disposable onboarding Keycloak only."""
import argparse
import base64
import json
import pathlib
import subprocess
import sys
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "keycloak"))
import bootstrap_onboarding as k

PROJECT = "ebank-secure-onboarding-qa"
BASE = "http://localhost:28400"

def run(path):
    # Validate the container label, loopback mapping and distinct volume before
    # creating a fictional outside-group identity. Never target official ports.
    def docker(*args):
        return subprocess.check_output(["docker", *args], text=True, stderr=subprocess.DEVNULL).strip()
    raw = docker("ps", "--filter", "label=com.docker.compose.project="+PROJECT,
                 "--filter", "label=com.docker.compose.service=keycloak", "--format", "{{.ID}}")
    assert raw and raw.isalnum()
    info = json.loads(docker("inspect", raw))[0]
    assert info["NetworkSettings"]["Ports"]["8080/tcp"] == [{"HostIp":"127.0.0.1","HostPort":"28400"}]
    assert any(m.get("Name") == PROJECT+"_keycloak-data" for m in info["Mounts"])
    values = dict(line.split("=",1) for line in path.read_text(encoding="utf-8-sig").splitlines()
                  if "=" in line and not line.startswith("#"))
    assert values["EBANK_KEYCLOAK_URL"] == BASE
    api = k.API(BASE, values)
    token = api.service_token(values["EBANK_ONBOARDING_CLIENT_ID"])
    payload = token.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload)%4)))
    assert BASE+"/admin/realms/ebank-realm" in claims["aud"]
    assert "ebank-api" not in claims["aud"]
    assert claims["resource_access"]["realm-management"]["roles"] == ["query-users"]
    assert "kc-admin-api" in claims["scope"].split()
    print("PASS exact Admin API audience and filtered query-users role",flush=True)
    name = "qa-outside-" + uuid.uuid4().hex[:12]
    api.a("POST","/users",dict(username=name,firstName="Fictional",lastName="Outside",
                              email=name+"@example.invalid",enabled=False),201)
    uid = k.single(api.a("GET","/users?username="+name+"&exact=true"), name,"username")["id"]
    gid = k.single(api.a("GET","/groups?search="+k.GROUP+"&exact=true"),k.GROUP)["id"]
    def deny(method, suffix, body=None):
        try:
            api.request(method,api.root+suffix,token=token,body=body,expected=403)
        except RuntimeError as err:
            assert str(err) == "Keycloak operation failed: HTTP 403"
        else:
            raise RuntimeError("Unexpected success")
        print("PASS scoped service denied " + method + " on outside-group user",flush=True)
    deny("GET","/users/"+uid)
    deny("PUT","/users/"+uid,{"enabled":True})
    deny("PUT","/users/"+uid+"/groups/"+gid)
    # This DELETE is intentionally attempted ONLY on the newly created fictional
    # QA identity; success is a blocker, never performed against real users.
    deny("DELETE","/users/"+uid)
    assert api.a("GET","/users/"+uid)["enabled"] is False
    print("PASS outside-group fictional identity remains disabled and intact",flush=True)

if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without Python -O")
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("--credentials-file",required=True,type=pathlib.Path)
    try:
        run(arg.parse_args().credentials_file)
    except Exception as exc:
        print("FAIL isolated permission test:",type(exc).__name__)
        raise SystemExit(1)
