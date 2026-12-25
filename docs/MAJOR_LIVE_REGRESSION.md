# E-Bank — integrated major-upgrade regression
25 December 2026 | Tested candidate: 302340b | Comparator: review/security-hardening 0c1534e

**Result: PASS for all requested functional test groups, including actual Telegram and database persistence.** No new blocking compatibility regression was observed. This does not constitute production security certification.

## Environment and provenance

- Separate project ebank-major-qa, application on loopback port 14300, Keycloak 28090, dedicated PostgreSQL, H2 and Keycloak volumes, generated fictional accounts/passwords, hardened network overlay and resource ceilings. Original project ebank-lab temporarily stopped with owner authorization; no original files or volumes overwritten.
- Spring Boot 4.1.4, Spring Cloud 2025.1.6, Spring Framework 7.0.12, Hibernate 7.4.18, Angular 22.3.4 / CLI 22.3.2, TypeScript 6.0.3. PostgreSQL 17.9 and Keycloak 26.8.2 unchanged.
- All five Java application images were built from the exact versioned, SHA-256-verified host-packaged JARs with the checked-in final runtime stages and actual pinned Temurin 21.0.13.1+2, verified in disposable offline probes. This is an artifact-based runtime build, not a fresh Maven multi-stage build. Angular Nginx runtime contains the exact previously verified production dist; all 17 artifact/template/script hashes verified, nginx syntax and runtime URL substitution passed. Python MCP/Telegram images were reuse-tagged because their source is unchanged from 7db5741 and already passed Linux tests.
- Actual QA image IDs (local):
  - discovery sha256:5d2618e6bde88e8a63d171ae5c640404d5250f469e91f635eebb02b63c450b60
  - customer sha256:6092436c232e8cd52eaa9e01acf54974b2c63936279da6a9ac6f1a272db329e7
  - ebank-service sha256:684da76113309d88cde2aafbeec245ef800864fcba683bb18ee1a16cc37a6805
  - credit-service sha256:7b03b7185e8d8eb648212ab1edb9d01a46df907a42a29b381d48c3783b673040
  - gateway sha256:9dd7e8fb022600032872bb8354902fc7270bb8d41d398c80202e487fa2589f1b
  - angular sha256:b80b9ad99d5f965f05e6273d47210096336efcb2d835b877c2f3bf2f1d2b42a8
  - MCP sha256:bd0adad0f1a82b1f831e234d00c8fc24f2b32b863bd099a4afef211134c9e71e
  - Telegram sha256:a333b4067713c80bf69d51e7178cff55b257498543dd5a502736c2d29ae64ee0
- Actual Edge browser via Playwright against Angular/Nginx/Gateway/Keycloak/Java/PostgreSQL. Actual signed-in Telegram Web chat with the owner's demo bot, not a mocked update. The real bot token was borrowed only during the isolated run, never saved in QA env or Git, never concurrently used by original and QA pollers. All credit data fictional; no actual financial transaction.

## Comparison with hardened baseline

| Scenario | 0c1534e hardened QA | 302340b major QA |
|---|---|---|
| 10 services / declared health checks | PASS; 9 healthy + idle bot | PASS; 9 healthy + real polling bot |
| HTTP 200 and nosniff through Nginx | PASS | PASS |
| Keycloak login PKCE S256, logout | PASS | PASS |
| Account overview and paginated credit history | PASS | PASS |
| Angular confirmation before POST; two unique requests | PASS | PASS |
| Cross-client separation; 390px mobile | PASS | PASS |
| Advisor metrics, date filter, reason, accept/refuse | PASS | PASS |
| Native API auth and idempotency collision | Tested at earlier regression level | PASS live: 401/403/404, replay 201 same record, changed payload 409 |
| Real browser lost-response/reload/retry | Unit regressions only | PASS: upstream committed but response lost; reload no auto POST, wrong draft blocked, same-key recovery, exactly one record |
| Repeated advisor decision | Earlier integration test | PASS live 409 |
| Real Telegram association and submission via MCP | QA token deliberately disabled; earlier historical real Telegram evidence | PASS with actual demo bot |
| Telegram duplicate Confirm and advisor refusal, same reference via /status | Not repeated in hardened QA | PASS live |
| PostgreSQL/credit service restart | PASS; 2 fictional rows preserved | PASS; 5 rows and exact fingerprint preserved |
| Original demo restored | PASS | PASS; exact original credit-row fingerprint unchanged, original real bot /status returns original two requests |

Expanded tests generated additional QA records; the counts are not comparable measures of performance or migration differences.

### Live browser checks

All four groups from ebank-angular/qa/browser.cjs passed. All five extended groups from the ignored local helper ebank-angular/.qa-screenshots/qa-major.cjs passed. Additional idempotency coverage exercised actual Gateway/API calls, a simulated lost browser response after actual upstream commit, same-tab reload/recovery, role and cross-owner access, rejected changed payload, rejected repeated decision, and protected route after logout. No test used original credentials or original credits.

### Actual Telegram → MCP → credit → Angular → Telegram

1. Fictional QA Amal initiated association in Angular. Real Telegram bot returned the short-lived confirmation code; Angular confirmed linked. No code/association token stored in report or screenshot archive.
2. Actual Telegram /credit, amount 4321 MAD, duration 9 months. Recap required explicit confirm. SQL count for that exact amount/duration/channel before confirm was 0.
3. Actual Confirm returned 'Demande enregistrée' and the QA reference ending 5A66, pending. Its route is the unchanged Telegram bot calling MCP submit_credit_request, backed by the major credit service. The same button was replayed once; bot rejected as expired and database count remained exactly 1.
4. A different QA customer GET denied 404; real Angular advisor refused the unique request with reason; owner history showed REJECTED and Refusée.
5. Actual Telegram /status by exact reference showed the matching Refusée decision and amount. Cropped live-chat receipt and refusal were visually captured in the browser activity (no unrelated chats/codes in those crops). The local screenshot archive contains the matching Angular association, channel, reference, advisor decision, owner history and cleanup evidence; it does not include raw Telegram messages or chat-list screenshots.
6. Fictional QA association revoked via guarded authenticated API; Angular Non associé confirmed while the rejected credit remained. Temporary association-code files removed. Initial UI revocation attempt timed out ambiguously; API reconciliation subsequently passed. No change to original association.

## PostgreSQL persistence and isolation

Final isolated QA counts before and after restarting PostgreSQL and credit-service:
- ANGULAR: 2 ACCEPTED, 1 PENDING, 1 REJECTED.
- TELEGRAM: 1 REJECTED.
- Total: 5, 2 accepted, 2 rejected, 1 pending. Exact hash of complete QA credit rows unchanged across restart, not merely counts.

After tests: stopped all major QA services and removed only the stopped QA Telegram container carrying borrowed token metadata (no mounts); no QA volumes deleted. Original ten containers restarted, all nine declared health checks healthy. Original credit count/status 2 total / 1 accepted / 1 rejected / 0 pending and full row fingerprint unchanged. A real read-only original Telegram /status subsequently returned the original 15000 MAD accepted and 25000 MAD refused records, not the QA credit. Original runtime and association restored. All other Docker projects untouched. Private QA volumes remain local and must not be published.

## Logs and limitations

- Pre-restart 10 services running, 9 configured health checks healthy. No unexpected application ERROR/FATAL/Traceback/linkage/BeanCreationException markers in nine non-PostgreSQL service logs during live tests. Credit/MCP/Gateway/Angular real workflows passed, no OOM or unplanned restart observed.
- One PostgreSQL ERROR was our ad hoc diagnostic query referencing a nonexistent telegram_links.status column. It was a read-only diagnostic error, unrelated to app functionality. The ten PostgreSQL FATAL 'terminating connection due to administrator command' lines came from the deliberate restart and rows then passed persistence.
- Eureka startup optional Jakarta Bean Validation provider missing (INFO with NoProviderFoundException) and one connection-cleaner ERROR/IllegalStateException during controlled shutdown. Both identical messages observed in 0c1534e hardened QA, not newly introduced functional regression. Gateway deprecated container-level @Valid warning is nonblocking; monitor framework release changes. Fresh-schema skip notices, default load-balancer cache, Swagger enabled, Keycloak development-mode, PostgreSQL development/locale warnings noted. No evidence of a blocking compatibility failure.
- The full Docker test uses the educational default schema policy. Actual Spring Boot 4 Flyway/Hibernate clean-schema test already passed separately against disposable PostgreSQL. Existing production-schema migration and rollback are not proven.
- Earlier measured dependency audits: 229 resolved Maven runtime entries with zero OSV matches; both npm full and production audit zero; Python constraints prior zero OSV matches. Not an exhaustive OS/base image/Keycloak/package-manager vulnerability scan and not proof of absence of vulnerabilities.
- Production remains blocked pending proper TLS/reverse proxy, production identity provision, secrets rotation/storage, paid/vendor support as needed, backup and restore rehearsal, service/OS/container scanning, ongoing advisories, real monitoring and penetration/security assessment; do not use real financial data. No new production deployment performed. Real bot status and duplicate replay verified, but a separate fresh /credit cancellation flow was not repeated in this major run (previous historical live cancellation and Python regressions remain valid).

## Evidence and reproduction

Runtime execution used 302340b; subsequent local report-only commit changes documentation, not tested code. Screenshots 19 originals in ebank-angular/.qa-screenshots (ignored): 12 baseline major-302340b screenshots and 7 extended/Telegram screenshots. They were inspected for no credentials, unrelated chat content or real-user identifiers; the credit amounts, references and names are fictional.

For repeat, provision a new QA project with fresh volumes and loopback ports, dedicated fictional passwords, separately verified revision-specific images, guarded helper and explicit single-poller maintenance window. Do not use existing populated QA volumes or older hardened review image tags. The locally retained orchestrator and helper are private QA artifacts; no real token included in source or evidence package. Do not run against the active original stack. No push, merge or overwrite of original application.

Screenshot SHA-256 inventory:
- 08e10bc9be64ad480fe4a7ba6d2b44da9346e6307411891d00c3863c8c3af754  major-302340b/angular-01-accueil.png
- b4d8125b1b97fb85cfe114e6611d91d1664be165a251b86e99a1584eb9eb1662  major-302340b/angular-02-login-keycloak.png
- ac4bf0c6bca4177cc2273873bc5e9f5e91c2b2cacdfe64135c258065b1f8c680  major-302340b/angular-03-espace-client.png
- f2c04c4e1fb99f034463978ce8b20192411e2b70b5f77a061f73a8bea3261ff7  major-302340b/angular-04-formulaire-credit.png
- 4286fe400d0cd215395d7d7aa7fbcc35b6393accc322bd563a155fff6eb19b3f  major-302340b/angular-05-recapitulatif.png
- 2aa5dbf3d59eabe98dea6e3c2d83ca45a53822190fd8879ae693a510ef1741a9  major-302340b/angular-06-demande-confirmee.png
- 55d824f1fc19214d6ab9c59cb231ab567b29120a08808c5ed25bd17feb7fa864  major-302340b/angular-07-historique.png
- 511c7f51be5a37e715f9e28d2c9f53b59ef328ae9a3f50cb5fcd506d7ad27443  major-302340b/angular-08-association-telegram.png
- 04197816b76738861a7d4c82d4dc65fad758eb8e375ac1800d721d4b9513a075  major-302340b/angular-09-acces-refuse.png
- 17746fd2599e3b2f66fc1d68a082d36f246d0f5ebfd756162af89a24fccec728  major-302340b/angular-10-conseiller.png
- a08f579b14054827c3a85799272857c5a84e3ddb0d344479721557b5680208cd  major-302340b/angular-11-filtre-date.png
- bcf3ce5af225ce4f1cb8811700b6e1023e3b7c3dcfaf32deebaeabd0e2c4c327  major-302340b/angular-12-decisions.png
- 18ccc1e22590ec453e50aaa666c87363a613d32122eb0e7d524614ae9fcc7560  major-ambiguous-response.png
- 99c70a5822c1d0ebfea02baa8ef1128665398961a91c2b666ba4a062078a0b3b  major-api-advisor-decision.png
- f89c674b8709aeb223c28abd69ba7e8d96957fb2e18ce39f761df012e8761a00  major-idempotency-reconciled.png
- 40ec42e2f586f52c4cec34f79cad1331ec5d0c0973fceb093457f591f3687485  major-telegram-advisor-refusal.png
- d76421f957c9929aff58e1f7a1e8de54f453a16bfd2a252a68b3a56bc483ff82  major-telegram-associated.png
- 72327aecf92e672a9f9e10b1112a7452d470bdd947c6721eaa96ab3a6ce1e718  major-telegram-client-refusal.png
- 533363c1294d18fc83c589c04ebb702c68ec0214e4cbe1fbd3fcc804c75433db  major-telegram-unlinked.png
