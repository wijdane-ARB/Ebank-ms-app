# Academic release review — final Kafka/notifications candidate

**GO for the academic release (25 December 2026). No push, merge, deployment or Classroom submission performed/authorized. Production remains NO-GO.**

Official source: Pr. Mohamed YOUSSFI, [Projet E-Bank - Suite et Version Finale](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details), all three pages directly reviewed on December 25. Deadline: December 27, 23:59. Runtime baseline 302340b, documentation freeze 1c6ff49 and fallback 0c1534e preserved. Tested candidate **47d9ea81e78bf30e5f71b0c665f7e7fb857df2e1**; QA-only harness isolation correction SHA-256 8C7739DA13EC8E37BFBCAA966E81743FC3CFA467520865A2238A2D1C1C6D56A0. All application source trees remained unchanged after the clean builds. Final documentation/evidence commit is the local branch HEAD.

## Mandatory assignment compliance

| Requirement | Final evidence |
| --- | --- |
| Spring Boot credit microservice, dedicated PostgreSQL, Gateway | PASS: fresh Flyway V1–V3, secured APIs and Angular. |
| Unique reference, PENDING, decision and reason, shared history | PASS: real browser baseline and extended. |
| Authenticated Angular amount/duration/confirmation, reference | PASS: PKCE S256, two browser-submitted fictional requests. |
| Real Telegram/MCP, association, recap, confirmation, reference | PASS: actual bot, 5,432 MAD / 10 months, one pending record, same reference in Angular. |
| Cancel before confirm, no new request | PASS: actual cancellation of 1,111 MAD / 5 months DB count zero; second recap count zero before confirm. |
| Advisor dashboard counts, period, mean processing time, both channels | PASS: real baseline dashboard and both-channel review, accept/refuse with obligatory reason. |
| Kafka creation and decision after commit, both channels, reference key, unique eventId | PASS: V3 atomic outbox, rollback tests, broker outage and recovery; 11 unique outbox events reconciled to all broker records. |
| Separate persistent notification service and secured Angular notifications | PASS: Flyway V1, Eureka/Gateway, visible client feed, decisions only. |
| Stop consumer before decision; restart and recover notification | PASS: zero rows while stopped, durable decision event, one notification after restart. |
| Replay identical event without duplicate notification | PASS: exact replay on broker, group lag zero, one DB/API/UI row. |
| Keycloak, customer and advisor role and ownership | PASS: anon 401, advisor notifications 403, cross-owner credit 404, second client notification absent. |
| Persistence | PASS: notification DB/service and credit DB/service restarted; both complete row fingerprints unchanged. |
| Extension: Telegram status via MCP | PASS: real bot returned Refusée for same fictional credit. |
| Code, configuration, README/demo steps, diagrams and evidence | PASS: clean source builds, updated actual diagrams, 25 new reviewed screenshots and historical evidence. |

## Actual experimental results

- **13 steady services running**, 12 declared healthchecks healthy, Kafka init exited 0. All five expected Eureka registrations UP (CUSTOMER-SERVICE, EBANK-SERVICE, CREDIT-SERVICE, GATEWAY-SERVICE, NOTIFICATION-SERVICE).
- 42/42 focused tests: credit 17 (including actual isolated PostgreSQL V1–V3 and enabled producer), notification 5 (including isolated PostgreSQL V1), gateway 3, Angular 17. Unchanged Java source builds 7/7 (discovery 1, customer 4, accounts 2). Python 9/9 offline real MCP protocol + fictional bot; both pip checks passed. No double counting Docker replays of unit tests.
- Browser baseline and extended PASS: PKCE, accounts, recap before submit, two requests, protected routes, mobile, period, decisions; same idempotency key/payload same ID, changed payload 409, cross-owner 404, repeated terminal decision 409, lost response and explicit same-key retry.
- Broker stopped: committed credit and pending outbox, restart delivered creation. Notification consumer stopped: advisor accepted, event durable, zero notifications; restart yielded one. Exact event replay delivered, group lag zero, one DB/API/UI record. Notification service and DB restarted with full fingerprint unchanged.
- Full reconciliation: 6 credits (Angular accepted3, pending1, refused1; Telegram refused1). 11 unique events: Angular creation5/decision4; Telegram creation1/decision1. 13 broker records: two identical duplicates (one creation retry after broker outage, one deliberate decision replay). All broker keys equal references, all IDs and payloads match committed outbox, all rows published. Five durable notifications for five final decisions, lag zero. At-least-once delivery, not end-to-end exactly-once.
- Real Telegram: QA association confirmed; canceled 1,111 MAD/5 months with zero rows. 5,432 MAD/10 months recap zero before confirm; explicit confirm creates one record; repeated confirm refused. Advisor refusal appears in owner Angular feed, real /status returns Refusée. QA association revoked; refused record retained.
- Original runtime restored twice. First launch failed at exhausted Docker default address pools; no candidate credit records created. Second used eight nonoverlapping private /24 subnets (optional compose.qa.ipam.example.yml). No prune or deletion of original/fallback volumes or networks. After final run, 10 original services restored and healthy, original exact credit fingerprint unchanged (2 rows, 1 accepted, 1 refused, 0 pending), original Telegram /status returned original 15,000 MAD accepted and 25,000 MAD refused, no QA request. Temporary token-bearing QA bot container removed; QA volumes retained, other services untouched.

## Clean Docker source build — 9/9

Exact source-only Git archives, no host JAR/dist and no cached application build layers, dedicated builders. Unchanged service trees match 1c6ff49, changed module trees match listed commits and final candidate. Six JVM images and Angular multi-stage; original Python Dockerfiles clean single-stage. Vendor Kafka, PostgreSQL, Keycloak are not application source builds.

| Application | Build | Source commit | Image digest |
| --- | --- | --- | --- |
| dicovery-sevice | PASS | 1c6ff49 | `sha256:86928fc3b2c97d87deb4b9709c5da54638205bc322d536b935abcc828f12cc91` |
| Customer-Service | PASS | 1c6ff49 | `sha256:aa1c920d398cfeaa45779625b13cd8be49bbe48b20a6307e28a960dc8e354315` |
| ebank-service | PASS | 1c6ff49 | `sha256:5c487753f4334a8e3ca770d163ac3f713067cb593a5f9a2fc4d6e51730f293ba` |
| mcp-server | PASS | 1c6ff49 | `sha256:53ff5d7efb0e47de4109d1c36f8c8e4249e3c33b670736603dd718f656af8652` |
| telegram-bot | PASS | 1c6ff49 | `sha256:782d829503a509ed4de12bcaeefcf31f6b8ac912c0aa0e2c235020adc77b73cc` |
| ebank-angular | PASS | e44812c | `sha256:591ccd2679d1b8bf1189bb3812df480810f98c5518f6828df0c3254554a3e118` |
| gateway-service | PASS | 42ba3e0 | `sha256:e6caef8d42e7c57d86798ed0a7f963f9ff5b47eff11917d617e4d57515ab11eb` |
| credit-service | PASS | 16ce2e9 | `sha256:731983ebe74ac1ad2d39db04bb67d4a716a5958dec21fede85d049317879b6d2` |
| notification-service | PASS | 7a91100 | `sha256:7b8590a16fdced90cfa3d0f48c29f8a0b7ef3d024f393d01f9e8e9c1abdf95a9` |

Official pinned Kafka image 4.4.0 sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f, runtime commit 1156b2752aaa28ea. Topic ebank.credit.events.v1, one partition/RF1, init 0, event network internal, no host port. Source-build manifest and log checksums included in evidence ZIP.

## Security and limitations

Runtime dependency inventories: 170 credit and 130 notification resolved Maven coordinates, zero affected versions from OSV queries. Kafka clients 4.2.2, Spring Kafka 4.1.4, patched compression dependencies lz4-java 1.11.4 and snappy-java 1.1.10.13. Previous Java/Angular/Python scans apply to unchanged dependencies. Docker Scout for public Kafka image failed downloading Java advisory database (unexpected EOF); no image-level clearance claimed. Apache [bundled-JVM CVE-2026-114938 mitigation](https://kafka.apache.org/blog/2026/11/19/mitigating-cve-2026-114938-java4shell-in-apache-kafka-deployments/) configured, not certified correction. Single-node plaintext Kafka is confined to a local internal network; real production requires TLS/SASL/ACL, high availability, monitoring, retention, secrets, backups, patched images and review.

Actual runtime log review: 22 Gateway HTTP 500 responses while notification service intentionally unavailable during restart, returned 200 after recovery. One Kafka producer failure during broker outage recovered via outbox. 10 FATAL-pattern lines on each PostgreSQL during controlled restart; no OOM. Existing nonblocking warnings and coordinator rediscovery; no unexplained blocking failure. Production should map dependency outages to deliberate 503 and bounded retry. Raw logs can contain event metadata; do not publish. Historical disk and network blocks retained.

## Evidence and publication commands

[25 genuine final browser PNGs](../screenshots/academic-final-47d9ea8/) with SHA256SUMS.txt, independently checked OCR, comparison against 22 nonempty private fields, metadata and bytes: zero findings, 11 contain fictional credit references only. Keep 19 major historical screenshots separate. Actual Telegram cancellation, submission and refusal were visually captured as cropped proof in the test conversation; versioned PNGs show corresponding Angular evidence, not fabricated Telegram screenshots. Aggregate logs contain no raw payloads, credentials, real IDs or private DB dumps.

Remote feature remained 28d520fc3f7d4894fec06404666066e9edc2b742 and main 93e4c3cad9339252a0fedab572d8c19213a0bd1c at read-only recheck. **No push or merge until explicit owner approval.**

```powershell
Set-Location 'D:\E-Bank-Major-Upgrade-20261225'
git status --short --branch
git fetch origin
git merge-base --is-ancestor origin/feature/ebank-credit-integration HEAD
if ($LASTEXITCODE -ne 0) { throw 'Feature diverged; review, never force-push.' }
git diff --check origin/feature/ebank-credit-integration...HEAD
if ($LASTEXITCODE -ne 0) { throw 'Diff check failed.' }
git log --oneline origin/feature/ebank-credit-integration..HEAD
# Only after owner approval:
git push origin HEAD:refs/heads/feature/ebank-credit-integration
gh pr create --repo wijdane-ARB/Ebank-ms-app --base main --head feature/ebank-credit-integration --title "E-Bank final academic release" --body "Validated Angular/Telegram/MCP, Kafka outbox and notification recovery/replay; see verification evidence."
gh pr checks --repo wijdane-ARB/Ebank-ms-app <PR_NUMBER> --watch
# Only after PR review and authorization:
gh pr merge --repo wijdane-ARB/Ebank-ms-app <PR_NUMBER> --merge
```

Use reviewed PR, not direct main mutation. Resolve conflicts in a separate clean worktree, not original D:\E-Bank-Integration.

## Historical frozen-snapshot decision (before authorized resumption)

# E-Bank — Academic release review / décision de livraison

Date: 25 December 2026. Frozen validated application code 302340b5c7ceaf96e6b05dbc11bbc4ac4f1fc3d0; regression documentation dfa7cd6af8629d1a704bb2962bb7f9b257c60901. The release review adds documentation/evidence only. No application changes, push, merge or deployment.

## Decision: NO-GO as complete academic submission

The existing implemented credit workflow is verified and suitable for demonstrating that portion of the project. The full academic assignment is **not complete**, because mandatory Kafka and notifications functions are absent. A successful clean source build cannot eliminate this functional blocker.

Primary source: Pr. Mohamed YOUSSFI, *Projet E-Bank — Travail complémentaire en groupe*, 3-page PDF attached to [Projet E-Bank – Suite et Version Finale](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details), posted 9 December, checked directly 25 December. Deadline displayed: **27 December 2026, 23:59**. Classroom displayed Assigned; GitHub link attached, not handed in. No submission action taken.

## Mapping official requirements to verified evidence

| Official requirement | Status / evidence |
|---|---|
| Spring Boot credit microservice and own DB, existing Gateway | PASS: credit-service, PostgreSQL, routed Angular APIs. |
| Unique reference, PENDING, accept/refuse reason, final decision persists | PASS: actual browser and API tests; exact database-row fingerprint after restart. |
| Authenticated Angular amount/duration/confirmation/reference | PASS: real Keycloak PKCE S256, actual Angular requests. |
| Genuine Telegram association from authenticated Angular account; amount, duration, recap, explicit confirmation, MCP call, returned reference | PASS: actual isolated Telegram 4321 MAD / 9 months, matching real reference in MCP/Angular and later Telegram status. |
| Same verified user identity and common Angular history; no request before Telegram confirmation | PASS: live common record and pre-confirmation database count zero; repeated Confirm rejected. Historical actual cancellation plus unchanged Python regression; fresh major cancellation not repeated. |
| Advisor counts pending/accepted/refused, average decision time, period filter for both channels | PASS: actual Angular dashboard, 4 Angular / 1 Telegram QA requests. |
| Kafka creation after DB commit, Angular and Telegram, Kafka key = credit reference | **FAIL: absent**. No broker, topic, Java Kafka producer or outbox implementation in frozen source. |
| Kafka event on advisor decision after DB persistence, reference as key, unique event ID | **FAIL: absent**. |
| Separate notifications microservice consuming decision events, persisting client-visible notifications in Angular | **FAIL: absent**. No consumer, notification DB, owner-scoped API, UI view or Compose service. |
| Idempotent notification processing for duplicate event | **FAIL: absent**. Credit submission idempotency does not satisfy notification event replay. |
| Keycloak OIDC, OAuth2/Spring Security; client sees own requests; advisor roles | PASS: real PKCE; live 401/403/404, denied other client and customer advisor endpoint. |
| One extension of choice | PASS: Telegram status extension; actual get_credit_request_status and /status confirmed after advisor refusal. |
| Mandatory demo: same client Angular + Telegram, shared advisor view, process Telegram, update counters and client status, reject cross-client access | PASS: live major QA, 19 screenshots and actual Telegram proof. |
| Mandatory demo: interrupted Telegram before confirm creates none | PASS for pre-confirmation no insertion in 302340b; prior actual cancellation in original demo, unchanged bot test coverage; repeat cancellation in final demo. |
| Mandatory demo: stop notification consumer before decision, restart/recover notification, replay identical event no duplicate | **FAIL: cannot execute because Kafka and notifications service absent**. |
| Repository code/config plus README launch, Kafka config, demo accounts, screenshots, scenarios | PARTIAL: current source/config, README and screenshots present; missing real Kafka configuration/instructions and tested scenario. Remote feature still older. |
| Architecture diagram covering both modes, Keycloak, MCP, Kafka exchanges | PARTIAL: verified current architecture includes Angular/Keycloak/MCP; Kafka exchanges currently only planned, not implemented. |

## Verified existing scope

- Previous hardened baseline: 0c1534e.
- Major integrated QA tested 302340b: 10 services, all 9 configured healthchecks; real browser baseline, extended authorization, lost response/idempotency recovery, actual Telegram through MCP, exact five-row PostgreSQL fingerprint after restart. Original ten-service runtime restored, original two credit rows fingerprint unchanged, original real Telegram status restored.
- Java source-level 21/21 tests including separate disposable PostgreSQL/Flyway; frontend 10/10, npm ci/typecheck/build pass, Python 9/9 previously verified on Linux. OSV 0 of 229 resolved runtime Maven versions, full/runtime npm 0; this does not certify OS/container or production security.
- 19 reviewed screenshots organized in screenshots/major-302340b with explicit SHA-256 list; all hashes equal previously captured major QA. See docs/MAJOR_LIVE_REGRESSION.md, docs/JAVA_MAJOR_MIGRATION.md, docs/MAJOR_UPGRADE_STATUS.md and VERIFICATION.md. No real credentials, private manifests, database dumps or unrelated chat screenshots in evidence.

## Safe preparation and publication commands — NOT AUTHORIZED TO RUN

The user instructed no pushes or merges. NO-GO remains binding until missing Kafka block is implemented, tested and reviewed with the owner's explicit decision to unfreeze. Commands below are for a future approved release only; **do not publish the current incomplete snapshot as final**.

Read-only remote query 25 Dec returned feature/ebank-credit-integration at 28d520fc3f7d4894fec06404666066e9edc2b742 and main at 93e4c3cad9339252a0fedab572d8c19213a0bd1c. Current feature is ancestor of dfa7cd6; remote may change, so recheck at publication. The existing origin URL redirects correctly to the canonical Ebank-ms-app repository.

PowerShell, only once the candidate passes all gates:

    Set-Location 'D:\E-Bank-Major-Upgrade-20261225'
    git status --short --branch
    git fetch origin
    git merge-base --is-ancestor origin/feature/ebank-credit-integration HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Feature has diverged; review changes, never force-push.' }
    git diff --check origin/feature/ebank-credit-integration...HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Diff checks failed.' }
    git log --oneline origin/feature/ebank-credit-integration..HEAD
    # After all approval and final checks (NOT NOW):
    git push origin HEAD:refs/heads/feature/ebank-credit-integration

Preferred merge by a reviewed pull request, not direct main mutation:

    gh pr create --repo wijdane-ARB/Ebank-ms-app --base main --head feature/ebank-credit-integration --title "E-Bank academic final release" --body "Validated release and supporting documentation; see repository verification."
    gh pr checks --repo wijdane-ARB/Ebank-ms-app <PR_NUMBER> --watch
    # Only after review and green required tests:
    gh pr merge --repo wijdane-ARB/Ebank-ms-app <PR_NUMBER> --merge

If Git-only integration is explicitly required instead, use a new, separate clean merge review:

    git fetch origin
    git worktree add -b review/academic-main-merge 'D:\E-Bank-Academic-Merge-Review' origin/main
    Set-Location 'D:\E-Bank-Academic-Merge-Review'
    git merge --no-ff origin/feature/ebank-credit-integration
    # Resolve conflicts transparently, run required tests and inspect status/diff.
    # After approved verification only:
    git push origin HEAD:refs/heads/main

Never force-push, never merge into the original local checkout, and never use the review commands against uncommitted original files.

## Required work if the freeze is explicitly lifted

Implement only the missing mandatory path, preserving the validated existing version: transactional outbox or equivalent reliably emitted creation/decision events after database commit; Kafka event ID and reference key; separate durable notification consumer with event-ID uniqueness, client-owner authorization and Angular display; Compose broker and consumer DB; record and verify consumer-stop/decision/restart/replay, plus updated architecture and README. Re-run source build, baseline regression, security checks and professor's exact demo. Until then, retain current as a validated partial academic demo.

Production readiness remains a separate NO-GO: real TLS and identity provisioning, credentials lifecycle, operating system/container scanning, monitoring, backup/recovery and operational security work remain.

## Clean source-based Docker build — incomplete (storage gate)

Previously, runtime images were assembled from verified host-built JARs and Angular dist; that was not a clean multi-stage source build. A new clean build was attempted from Git-exported exact dfa7cd6 tracked source, no host target or dist, no private env, and no cached application build layers.

| Application service | Clean source build | Evidence |
|---|---|---|
| Discovery (Eureka) | PASS, actual multi-stage | Patched Temurin 21.0.13.1+2 build/runtime, Maven compile/verify 1/1 passed, fresh JAR repackage and runtime copy; image SHA256 268a319b8bdad6e05fde8ab5b6eb240391d91528fde7d48d828433f73cc457b9. |
| MCP server | PASS, clean single-stage | Python 3.12.16, pip 26.3.1, 7/7 source/dependency hashes inside image, pip check PASS, non-root; image SHA256 1ec81d9730a9cdf2fb17cc6b91fa47bc5d85c2cd9ddb4bf3e01524fb504e3b92. |
| Telegram bot | PASS, clean single-stage | Python 3.12.16, pip 26.3.1, 7/7 source/dependency hashes, pip check PASS, non-root; image SHA256 16bab9074c182f5e08b7aca1b8aa334edf0005ca5bc836dc217f64d298e56f04. Offline suite 9/9 passed using real loopback MCP with simulated Telegram, no real token. |
| Customer, e-bank account, Credit, Gateway | NOT RUN for clean source multi-stage | Prior host source compile/package/test and artifact-based live regression PASS; not counted as clean Docker source builds. |
| Angular | NOT RUN for clean source multi-stage | Source-only context and exact lock prepared, prior production dist/NGINX and actual browser PASS; not counted as clean Docker source build. |

Result: **3/8 clean application-source images passed; 5/8 not run; no full source-build pass**. Keycloak and PostgreSQL are vendor images, not project-specific source builds. D: physical free space fell from about 5.9 GiB to 3.30 GiB. The uniquely dedicated Java build cache reclaimed 2.102 GB internally, but this did not restore Windows free disk space. Additional Java/Angular builds risk breaching the 2.5 GiB preservation reserve. No shared Docker prune, original/fallback images/volumes or active service changes. Cloud fallback was checked: Docker, Buildx, Podman and BuildKit not available; no source transferred or packages installed there. Resume clean builds later with sufficient physical capacity, a fresh isolated builder/source archive and no shared cache deletion. Local source build logs/manifest are separately retained on the owner's computer; the image identifiers above identify actual successful artifacts.

## Final diff/privacy review

Base feature 28d520f to dfa7cd6: 4 commits, 81 changed files, 98 newly reachable blobs and 154 distinct final-tree blobs (182 files). Original environment 10 actual nonempty secret values matched 0; no recognizable token, private-key, functional Telegram deep link or generated build/db/secret files tracked. Fixture/placeholder matches reviewed; 17 historical screenshots OCR/metadata reviewed, fictional references only. Follow-on audit of 27 documentation/evidence files included 19 screenshots + SHA manifest + 7 Markdown files; all 19 original/report/ZIP hashes match; zero current original/QA secret matches and no personal email, handle, phone, association code or real chat identity detected by OCR. No original or fallback change. Final subsequent changes are documentation build-status corrections only.

Caveat: broad Angular Dockerfile COPY may include ignored QA files from a dirty working directory; do not build from such a context. Use verified Git-exported source as documented. Targeted exact-value/pattern/OCR audit is not a universal secret detector. No actual private env, raw Telegram chat, private manifests, builds or DB dumps included.
