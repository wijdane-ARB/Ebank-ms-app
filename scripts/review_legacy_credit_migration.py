"""Read-only planner + transactional rollback rehearsal for old credit rows.

No live target supported. Requires an isolated migration-only PostgreSQL
container, network none, with separately restored legacy/final databases.
The private identity proof JSON comes from verified actual OIDC sessions.
Does not create events, transfer grants, bind Telegram, or change a live DB.
"""
import argparse
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import re
import subprocess

REVIEW_CONTAINER = "ebank-legacy-migration-review"
SOURCE = "legacy_credit"
TARGET = "review_credit"
DB_USER = "postgres"
COLUMNS = ("advisor_id", "amount", "channel", "customer_id", "decided_at",
           "decision_reason", "duration_months", "intent_key", "owner_key",
           "reference", "status", "submitted_at")


def check(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, input=None):
    result = subprocess.run(args, input=input, capture_output=True, text=True)
    if result.returncode:
        # stderr can contain private data; do not print postgres errors here.
        raise RuntimeError("Review-only command failed; inspect private logs locally.")
    return result.stdout


def preflight():
    info = json.loads(run("docker", "inspect", REVIEW_CONTAINER))[0]
    check(info["Name"] == "/" + REVIEW_CONTAINER, "Unexpected container")
    check(info["Config"]["Labels"].get("ebank.migration.review") == "true",
          "Explicit disposable migration review label required")
    check(info["HostConfig"]["NetworkMode"] == "none", "Network must be none")
    check(not info["HostConfig"].get("PortBindings"), "No port published")
    check(info["State"]["Running"], "Review container unavailable")
    for mount in info["Mounts"]:
        check(mount["Type"] == "volume" and mount["Name"].startswith(REVIEW_CONTAINER),
              "Only dedicated review-owned volumes may be mounted")


def sql(db, statement):
    check(db in (SOURCE, TARGET), "No live database supported")
    return run("docker", "exec", "-i", REVIEW_CONTAINER, "psql", "-U", DB_USER,
               "-d", db, "-XAt", "-v", "ON_ERROR_STOP=1", input=statement)


def rows(db, name):
    check(name in ("credit_requests", "telegram_links", "credit_outbox"),
          "Unsafe table name")
    return [json.loads(s, parse_float=Decimal) for s in sql(db, f"SELECT row_to_json(t) FROM {name} t").splitlines() if s]


def literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        raise ValueError("Unexpected Boolean")
    if isinstance(value, Decimal):
        check(value.is_finite(), "Nonfinite decimal")
        return "'" + format(value, "f") + "'"
    if isinstance(value, (str, int)):
        # explicitly set standard_conforming_strings=on in transaction.
        return "'" + str(value).replace("'", "''") + "'"
    raise ValueError("Unexpected SQL literal type")


def verify_proofs(old_path, new_path):
    proof = []
    for path, project, port in ((old_path, "ebank-lab", 18089),
                                 (new_path, "ebank-academic-final-qa2", 28090)):
        items = json.loads(path.read_text(encoding="utf-8"))
        check({i["username"] for i in items} == {"amal", "samir", "conseiller"},
              "Missing/extra demo identities")
        seen = {}
        for i in items:
            check(i["project"] == project and i["issuer"] ==
                  f"http://localhost:{port}/realms/ebank-realm",
                  "Proof issuer/project mismatch")
            check(re.fullmatch(r"[a-f0-9]{64}", i["ownerKey"]), "Invalid hash")
            check(hashlib.sha256((i["issuer"] + "\0" + i["subject"]).encode()).hexdigest()
                  == i["ownerKey"], "Owner hash mismatch")
            check(i["role"] == ("CONSEILLER" if i["username"] == "conseiller" else "CLIENT"),
                  "Role mismatch")
            if i["role"] == "CLIENT":
                check(type(i["customerId"]) is int and i["customerId"] > 0,
                      "Invalid verified customer id")
            check(i["subject"] not in seen, "Duplicate subject in proof")
            seen[i["subject"]] = i
        proof.append(seen)
    old, new = proof
    check(old.keys() == new.keys(), "Subject sets differ, do not infer identities")
    return {
        o["ownerKey"]: (o, new[s])
        for s, o in old.items()
        if o["role"] == new[s]["role"] and o["username"] == new[s]["username"]
    }


def make_plan(old_rows, new_rows, mappings):
    targets = {r["reference"] for r in new_rows}
    unique = {(r["owner_key"], r["channel"], r["intent_key"]) for r in new_rows}
    projected = []
    for old in old_rows:
        check(set(old) >= set(COLUMNS) | {"id"}, "Legacy schema incompatible")
        check(old["reference"] not in targets, "Reference collision")
        check(old["owner_key"] in mappings, "Unverified legacy credit owner")
        source, dest = mappings[old["owner_key"]]
        check(source["role"] == dest["role"] == "CLIENT", "Invalid owner role")
        check(old["customer_id"] == source["customerId"], "Old customer ID mismatch")
        if old["status"] != "PENDING":
            check(old["advisor_id"] in mappings and
                  mappings[old["advisor_id"]][0]["role"] == "CONSEILLER",
                  "Unverified legacy advisor identity")
        new = dict(old)
        new["owner_key"] = dest["ownerKey"]
        new["customer_id"] = dest["customerId"]
        # Keep legacy advisor key unchanged; it authenticates original provenance.
        k = (new["owner_key"], new["channel"], new["intent_key"])
        check(k not in unique, "Projected idempotency-key collision")
        unique.add(k)
        targets.add(new["reference"])
        projected.append(new)
    return projected


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--private-proof-dir", required=True, type=Path)
    args = ap.parse_args()
    root = args.private_proof_dir.resolve(strict=True)
    check(root.is_dir() and not (root / ".git").exists(), "Private directory required")
    preflight()
    mappings = verify_proofs(root / "identity-proof-ebank-lab.json",
                             root / "identity-proof-ebank-academic-final-qa2.json")
    old, current = rows(SOURCE, "credit_requests"), rows(TARGET, "credit_requests")
    check(len(old) > 0, "Legacy copy empty")
    plan = make_plan(old, current, mappings)
    old_links, new_links = rows(SOURCE, "telegram_links"), rows(TARGET, "telegram_links")
    for link in old_links:
        check(link["owner_key"] in mappings, "Unverified legacy Telegram link owner")
        s, d = mappings[link["owner_key"]]
        check(s["role"] == "CLIENT" and link["customer_id"] == s["customerId"],
              "Legacy Telegram link ownership mismatch")
    original_outbox_count = len(rows(TARGET, "credit_outbox"))
    # Avoid advancing the live/target identity sequence even in a rehearsal by
    # assigning candidate PKs above the current maximum; actual apply would use
    # proper sequence assignment, not these provisional IDs.
    max_id = max((r["id"] for r in current), default=0)
    stmt = ["BEGIN;", "SET LOCAL standard_conforming_strings=on;"]
    private_mapping = []
    for idx, r in enumerate(plan, 1):
        new_id = max_id + idx
        keys = ("id",) + COLUMNS
        values = [literal(new_id)] + [literal(r[k]) for k in COLUMNS]
        stmt.append("INSERT INTO credit_requests ("+",".join(keys)+") VALUES ("+
                    ",".join(values)+");")
        private_mapping.append({"old_id": r["id"], "review_id": new_id,
                                "reference": r["reference"],
                                "new_owner_key": r["owner_key"]})
    refs = ",".join(literal(r["reference"]) for r in plan)
    stmt.extend([
        "SELECT 'ROW='||row_to_json(t)::text FROM credit_requests t WHERE reference IN ("+refs+");",
        "SELECT 'CREDIT_COUNT='||count(*) FROM credit_requests;",
        "SELECT 'OUTBOX_COUNT='||count(*) FROM credit_outbox;",
        "ROLLBACK;",
    ])
    # Only the isolated review target is reached; the rollback is mandatory.
    result = sql(TARGET, "\n".join(stmt))
    inserted = {r["reference"]:r for r in (json.loads(line[4:], parse_float=Decimal) for line in result.splitlines() if line.startswith("ROW="))}
    check(set(inserted) == {r["reference"] for r in plan}, "Projected refs mismatch")
    check(all(all(row[k] == inserted[row["reference"]][k] for k in COLUMNS) for row in plan), "Projected monetary/decision/history mismatch")
    check(f"CREDIT_COUNT={len(current)+len(plan)}" in result, "Unexpected projected count")
    check(f"OUTBOX_COUNT={original_outbox_count}" in result, "Unexpected Kafka outbox change")
    check(len(rows(TARGET, "credit_requests")) == len(current), "Rollback credit count differs")
    check(len(rows(TARGET, "credit_outbox")) == original_outbox_count, "Outbox changed")
    # Persist reviewed provisional mapping ONLY to user-private storage.
    with (root / "legacy-migration-rehearsal.PRIVATE.json").open("x", encoding="utf-8") as f:
        json.dump({"mapping":private_mapping, "status":"ROLLBACK completed; not applied",
                   "decision":"Telegram association requires explicit secure rebind; no grants transferred",
                   "legacy_advisor_key":"unchanged original issuer provenance"}, f, indent=2)
    print("PASS restored copies: legacy credits =",len(old),
          "target credits =",len(current), "projected =",len(current)+len(plan))
    print("PASS exact reference/idempotency/owner/amount/status/decision checks; target rollback verified; outbox unchanged")
    print("Bound Telegram associations old/new:",
          sum(r["telegram_user_id"] is not None for r in old_links),
          sum(r["telegram_user_id"] is not None for r in new_links),
          "; none copied, secure re-association required")
    print("No live DB access or modification; no historical Kafka notification generated.")


if __name__ == "__main__":
    main()
