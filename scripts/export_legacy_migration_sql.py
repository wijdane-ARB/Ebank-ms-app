"""Produce a private transactional SQL proposal from *fresh restored copies*.

Uses the same isolated review preflight and exact identity mapping as the
validated rollback rehearsal. No access to live databases. Output contains
private values; never commit. Default execution semantics are ROLLBACK; the
reviewed script would only commit when psql is passed approved_apply=true.
"""
import argparse
import json
from pathlib import Path
import re

from review_legacy_credit_migration import (
    COLUMNS, SOURCE, TARGET, check, literal, make_plan, preflight, rows, sql,
    verify_proofs,
)

# Use deterministic order and full row contents; SQL SHA-256 is computed
# against the newly restored target and checked in the same locked transaction.
TABLE_KEYS = {
    "credit_requests": "id",
    "credit_outbox": "id",
    "telegram_links": "owner_key",
    "telegram_grants": "grant_hash",
}


def fp_expression(table):
    check(table in TABLE_KEYS, "Unexpected fingerprint table")
    key = TABLE_KEYS[table]
    return ("SELECT encode(sha256(convert_to(coalesce(string_agg("
            f"row_to_json(t)::text,E'\\n' ORDER BY t.{key}),''),'UTF8')),'hex') "
            f"FROM {table} t")


def scalar(db, expression):
    result = sql(db, expression + ";").strip()
    check(re.fullmatch(r"[a-f0-9]{64}", result), "Invalid fingerprint")
    return result


def export(private_dir):
    preflight()
    maps = verify_proofs(private_dir / "identity-proof-ebank-lab.json",
                         private_dir / "identity-proof-ebank-academic-final-qa2.json")
    old, target = rows(SOURCE, "credit_requests"), rows(TARGET, "credit_requests")
    plan = make_plan(old, target, maps)
    check(plan, "No legacy entries")
    before = {t: scalar(TARGET, fp_expression(t)) for t in TABLE_KEYS}
    source = scalar(SOURCE, fp_expression("credit_requests"))
    # The account/identity/Telegram mapping proof must have been renewed and
    # accepted before fresh copy rehearsal. Abort on conflicting new rows.
    stmts = [
        "\\set ON_ERROR_STOP on",
        "BEGIN ISOLATION LEVEL SERIALIZABLE;",
        "SET LOCAL standard_conforming_strings=on;",
        "LOCK TABLE credit_requests,credit_outbox,telegram_links,telegram_grants IN ACCESS EXCLUSIVE MODE;",
        "DO $guard$ BEGIN",
    ]
    for table, fingerprint in before.items():
        stmts.append(f"IF ({fp_expression(table)}) <> '{fingerprint}' THEN "
                     f"RAISE EXCEPTION 'Target {table} changed since review'; END IF;")
    stmts.append("END; $guard$;")
    stmts.append("CREATE TEMP TABLE reviewed_mapping (old_id bigint, new_id bigint, reference varchar(48));")
    for row in plan:
        cols = ",".join(COLUMNS)
        vals = ",".join(literal(row[k]) for k in COLUMNS)
        stmts.append(f"WITH inserted AS (INSERT INTO credit_requests ({cols}) VALUES ({vals}) RETURNING id,reference) "
                     f"INSERT INTO reviewed_mapping SELECT {row['id']},id,reference FROM inserted;")
    stmts.append("DO $verify$ BEGIN")
    stmts.append(f"IF (SELECT count(*) FROM credit_requests) <> {len(target)+len(plan)} THEN RAISE EXCEPTION 'Unexpected target count'; END IF;")
    for row in plan:
        # SQL IS NOT DISTINCT FROM checks every old field, including NULL.
        predicates = " AND ".join(f"{k} IS NOT DISTINCT FROM {literal(row[k])}" for k in COLUMNS)
        stmts.append("IF NOT EXISTS (SELECT 1 FROM credit_requests WHERE " +
                     predicates + ") THEN RAISE EXCEPTION 'Historical row mismatch'; END IF;")
    for table in ("credit_outbox","telegram_links","telegram_grants"):
        stmts.append(f"IF ({fp_expression(table)}) <> '{before[table]}' THEN "
                     f"RAISE EXCEPTION 'Unexpected {table} change'; END IF;")
    stmts += [
        "END; $verify$;",
        "SELECT * FROM reviewed_mapping ORDER BY old_id;",
        "\\if :{?approved_apply}",
        "  \\if :approved_apply",
        "    COMMIT;",
        "  \\else",
        "    ROLLBACK;",
        "  \\endif",
        "\\else",
        "  ROLLBACK;",
        "\\endif",
    ]
    # Fresh, private location; never replace an existing reviewed proposal.
    with (private_dir / "legacy-migration-reviewed.PRIVATE.sql").open("x", encoding="utf-8") as f:
        f.write("\n".join(stmts)+"\n")
    with (private_dir / "legacy-migration-fingerprints.PRIVATE.json").open("x", encoding="utf-8") as f:
        json.dump({"sourceCredit":source,"target":before,"legacyCount":len(old),
                   "finalCount":len(target),"proposedCount":len(plan),
                   "warning":"Restore fresh copies, review before application; default rollback."},f,indent=2)
    print("Prepared private proposal",len(plan),"rows under locked exact target fingerprints.")
    print("No live database connection, no write was executed.")


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--private-proof-dir",required=True,type=Path)
    args=p.parse_args()
    export(args.private_proof_dir.resolve(strict=True))
