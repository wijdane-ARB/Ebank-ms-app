#!/usr/bin/env python3
"""Measure actual Java ChatClient/MCP requests against a dedicated fictional QA fixture.

No model unload, external calls, writes, credential output, or requests to the
official E-Bank stack. First request is labelled cold only if Ollama reports
the selected model absent immediately before it. No claims of cold state if
Ollama cannot be inspected. Use after the fixture and agent are started.
"""
import argparse
import json
import statistics
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def loopback(url, required_port=None):
    parsed = urllib.parse.urlsplit(url)
    if (parsed.scheme != "http" or parsed.hostname not in ("localhost", "127.0.0.1")
            or parsed.username or parsed.password or parsed.query or parsed.fragment
            or (required_port is not None and parsed.port != required_port)):
        raise ValueError("Only the isolated loopback QA services are permitted")
    return url.rstrip("/")

def request(url, body=None, token=None):
    headers = {} if token is None else {"Authorization": "Bearer " + token}
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers=headers)
    with OPENER.open(req, timeout=130) as response:
        return json.load(response)

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--fixture", type=Path, required=True, help="Private fictional fixture metadata")
    ap.add_argument("--agent", default="http://127.0.0.1:18865")
    ap.add_argument("--model", default="qwen2.5:7b")
    ap.add_argument("--repeats", type=int, default=3)
    ap.add_argument("--out", type=Path, required=True)
    opt = ap.parse_args()
    if not 2 <= opt.repeats <= 10:
        ap.error("repeats must be between 2 and 10")
    agent = loopback(opt.agent, 18865)
    meta = json.loads(opt.fixture.read_text(encoding="utf-8"))
    fixture = loopback(meta["mcpUrl"].replace("/ai-mcp", ""), 18862)
    if loopback(meta["issuer"], 18862) != fixture + "/fiction":
        raise ValueError("Fictional fixture issuer mismatch")
    token = meta["clientToken"]
    before = request(fixture + "/fiction/evidence")
    rows = []
    for i in range(opt.repeats):
        try:
            running = request("http://127.0.0.1:11434/api/ps")["models"]
            state = "warm" if any(x.get("name") == opt.model or x.get("model") == opt.model for x in running) else "cold-observed"
        except Exception:
            state = "unknown"
        started = time.perf_counter()
        try:
            result = request(agent + "/api/ai/chat",
                {"sessionId": str(uuid.uuid4()), "message": "Quel est mon solde ?"}, token)
            passed = (result.get("status") == "OK" and result.get("pending") is None
                      and result.get("data", {}).get("totalBalance") == "100.01")
        except Exception:
            passed = False
        rows.append({"trial": i + 1, "residency_before": state,
                     "latency_seconds": round(time.perf_counter() - started, 3), "pass": passed})
    after = request(fixture + "/fiction/evidence")
    no_writes = all(k in before and k in after and before[k] == after[k] for k in ("webSubmitCalls", "distinctWebCredits"))
    valid_warm = [x["latency_seconds"] for x in rows if x["residency_before"] == "warm" and x["pass"]]
    output = {"environment": "genuine Spring AI/Ollama/MCP; fictional downstream fixture",
              "model": opt.model, "trials": rows, "no_new_credit_writes": no_writes,
              "warm_median_seconds": statistics.median(valid_warm) if valid_warm else None}
    opt.out.write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(output, indent=2))
    return 0 if no_writes and all(x["pass"] for x in rows) else 1

if __name__ == "__main__":
    raise SystemExit(main())
