# E-Bank — local remediation report (25 December 2026)

**Historical fallback report only.** These findings and pending deployment
tests concern Spring Boot 3.5 / Angular 20 before the separate major upgrade.
Do not interpret this table as current dependency or runtime evidence.
See [major live regression](docs/MAJOR_LIVE_REGRESSION.md),
[major Java migration](docs/JAVA_MAJOR_MIGRATION.md) and
[major upgrade status](docs/MAJOR_UPGRADE_STATUS.md).

The complete official academic assignment also requires Kafka creation and
decision events, a separate notification microservice and Angular display,
and a consumer-stop/restart/replay test with idempotency. None of these is
implemented or tested in the fallback or major candidate. The academic
release remains NO-GO.

## Scope and preservation

Separate worktree: `review/security-hardening`, based on `28d520f`, with the owner's existing uncommitted UI and Telegram corrections copied into the review. The original E-Bank checkout, running containers, PostgreSQL volumes and existing demo accounts were not replaced. No GitHub push or merge. Private .env was not copied.

## Changes and verification

| Finding | Local correction | Evidence |
|---|---|---|
| Outdated frontend packages | Compatible Angular 20.3.x, CLI, Vite, Piscina and semver updates | Production npm audit 0; typecheck/build pass; full development audit 17 (5 high, 12 moderate, 0 critical) vs 39 originally |
| Outdated Java/Python packages | Spring Boot 3.5.16, Cloud 2025.0.3, compatible patched transitive versions; MCP 1.30.0, PyJWT 2.15.1, pip 26.3.1 and exact constrained libraries | All 5 Java modules tested and packaged; Python pip check; OSV checks below |
| Duplicate credit on interrupted browser submit | Account-scoped session retry key and draft fingerprint, same-intent explicit retry | Node regression tests and concurrent backend idempotency test |
| Stale authenticated display and private data | Clear authorization state and protected view on expiration or failed refresh, reject stale refresh results | Node regression tests, including visibility and 401 checks |
| Unbounded reads and inconsistent aggregate metrics | Server-side pagination, stable timestamp/ID ordering, bounded legacy reads, aggregate SQL on full filtered range in a repeatable-read dashboard snapshot | Credit integration tests, Angular typecheck/build |
| Local timezone inconsistency | UTC date display and filter alignment | Node date-time regression test |
| Excess access in legacy account/customer services | Advisor access restricted to credit management; client accounts scoped; administrator access retained | Customer and e-bank security regression tests |
| Schema drift and stale Telegram authorization material | Opt-in Flyway V1 baseline schema and V2 indexes, Hibernate validation in prod profile; scheduled expiry cleanup of unused grants and pending links only | Disposable PostgreSQL 17.9 migrations and persistence workflow, retention test; existing demo database untouched |
| Telegram polling retries | Ordered retry before advancing offset, bounded failure handling, replay-safe same intent | Python test on Windows and Linux; previous live bot demo evidence preserved |
| Insecure default deployment | Separate hardened and QA overlays, loopback exposure, segmented networks; Nginx headers, no-store, rate limits, query-free logs; production candidate with dedicated Keycloak DB and no demo seeds | All four Compose variants validate; Nginx syntax validated. New whole-stack deployment is not verified |
| Missing continuous verification | Local CI workflow for Java/PostgreSQL, Python, frontend and Compose, audits | YAML parsed; local checks passed; remote CI not executed |
| Missing documentation/evidence | Updated README, security/deployment docs, verification notes and cropped live cancellation screenshot | Prior running demo evidence explicitly separated from upgraded source |

## Verified tests

- Java: 20/20 (credit 12, customer 4, e-bank 2, discovery 1, gateway 1). Credit includes 10 H2 integration tests, 1 retention test, 1 fresh PostgreSQL migration/workflow test. All five service JARs packaged.
- Angular: 10/10 focused Node regressions; typecheck and production build passed. These are not full end-to-end browser tests.
- Python: 9/9 on Windows and again on Linux Docker with no external network and no real token; real loopback MCP socket used within the tests. This does not repeat the real Telegram production-path demonstration.
- Final Java runtime dependency audit: 195 unique Maven package-version combinations, 10 affected package-version entries in OSV. Remaining families: Reactor 3.7.19, Spring Boot 3.5.16, Spring Framework 6.2.19, Spring Cloud Context 4.3.3 and Spring Security 6.5.11. Compatible open-source patch versions were not available for all residual alerts; a tested major-line migration or vendor-supported releases are required. Do not represent this as a clean software composition audit.
- Python: 29 constrained packages plus pip, no OSV matches at the time of review. npm production audit 0; development toolchain remains 5 high and 12 moderate. No operating-system, container-base or complete Keycloak CVE clearance was established.
- Privacy: 180 tracked/nonignored files examined in the final review against both the original and isolated QA environment secret values and common token/private-key signatures; zero matches. Review checkout has no private .env. This is a targeted check, not proof of absence of all secrets or personal data.

## Remaining gates

1. Live regression of the remediated ten-service stack in the distinct QA project, then controlled rollout if desired. The current live stack still uses the previous images. Do not start a second poller with the real Telegram token. The original live database remained at 2 demo requests (1 accepted, 1 rejected, 0 pending).
2. Current Docker engine already hosts multiple unrelated projects. A second full stack with roughly 5.5 GiB resource ceilings was not launched to avoid memory pressure and interruption of existing applications.
3. Production remains a candidate, not a banking-ready deployment: TLS, trusted reverse proxies, real realm provisioning, credential rotation, externalized secrets, backups/restores, legacy persistence decisions, dependency major-line migration, complete container scan, and operational security verification remain. Do not deploy real financial data.
4. Browser retry marker survives reload in the same tab; closing or clearing session storage can lose an unresolved marker. Reconcile with credit history before restarting; the fingerprint is not anonymization. Offset pagination can shift under concurrent inserts; the dashboard itself uses a consistent snapshot.
5. Review and approval before any publication. Nothing has been pushed or merged.

See DEPLOYMENT_HARDENING.md, SECURITY.md, the existing VERIFICATION.md, and module-specific tests for reproduction details.

### Historical fallback-only prebuilt QA images (not present in major snapshot)

All eight reviewed application images (five Java, Angular, MCP, Telegram) were built locally under distinct review tags. They do not replace the running demo. The historical fallback-only `compose.review-images.yml` selected these images without rebuilding. This overlay is intentionally absent from the major snapshot; do not use older images to represent the major candidate. A separate ignored .env.qa was created with random fictional credentials, distinct ports, and no real Telegram token.

    docker compose -p ebank-remediation-qa --env-file .env.qa -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml -f compose.review-images.yml config --quiet

After confirming sufficient Docker resources, replace the final `config --quiet` with `up -d --no-build --pull never --wait` for an isolated integration test. No containers have been launched. This overlay is local-only while the tags exist; cross-machine reproduction uses the source Dockerfiles.
