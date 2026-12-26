# Gestionnaire security and API audit

## Scope and baseline

Read-only source audit of the isolated `feature/gestionnaire-auth-improvements` worktree, initially based on validated local revision `d825e13` (academic release documentation and interface). The original deployments and volumes were not modified. No credential values or private user records were read into this report. This is a focused regression review, not a production security certification.

### Initial findings

- Keycloak declares four enabled demo identities: two with CLIENT, one CONSEILLER and one ADMIN. ADMIN authentication itself is intentional; the pre-change Angular frontend has no ADMIN route. `Auth.home()` redirects ADMIN to the denied page, the shell treats every non-advisor as a client, and the deny-page return goes to connexion without clearing a valid session. Fix frontend navigation without granting additional roles.
- Existing management APIs already support the requested customer and bank-account administration. No new management permissions, destructive endpoints or schema changes are necessary.
- Gateway validates JWT signature using JWKS, issuer, audience `ebank-api` and Bearer type. It authenticates routed business endpoints, admits CORS preflight from the configured frontend origin, denies unlisted routes and confines notifications to exact GET. It intentionally delegates role and object authorization to the downstream microservices, which independently verify tokens. A gateway authentication check is not a substitute for service-level access control.
- Customer-Service resolves a client using immutable JWT issuer+subject, not mutable email/username, and returns only its own record. Its list endpoint returns a single self record for CLIENT, and unrelated ID lookups fail with 404. Identity fields are excluded from JSON. The ADMIN create DTO accepts name and email only; persisted identity fields stay null. This intentionally creates a banking record, not a Keycloak identity. Demo binding uses fixed issuer+subject pairs when enabled; there is no safe identity provisioning endpoint for new real users in this release.
- Account Service reads client accounts by resolved customer ID and denies another customer's ID. ADMIN can list all accounts and create for a verified customer; create performs an authenticated Customer-Service lookup. DTO requires positive customer ID, nonnegative decimal with at most 17 whole and 2 fractional digits, CURRENT or SAVINGS type. No account deletion, arbitrary balance edit or transfer operation is exposed by this interface.
- Existing credit service validates JWT issuer, audience, type and subject; requires CLIENT for personal credit and Telegram APIs and CONSEILLER for advisor endpoints. A required idempotency key plus persistence uniqueness/transaction handling protects credit creation against duplicate submission; row locking and PENDING check prevent changing a decided credit. The advisor must give the required justification. Transactional outbox is part of the credit transaction and Kafka publishing retries without changing event IDs. Consumer persists decisions before acknowledging and deduplicates by event ID. Notification API only serves the owner hashed from issuer+subject; ADMIN and advisor do not inherit it.
- Current persistent storage: file H2 for customer/account services (dedicated `customer-data`, `accounts-data` volumes mounted at `/data`); PostgreSQL for credit/notification (distinct DB volumes); Keycloak and Kafka have separate state. Default non-Compose H2 URLs are in-memory and used by tests. Do not migrate or reset. In particular, issuer changes alter the identity lookup and notification owner hashes. Do not change issuer or copy/reuse volumes across environments casually, and preserve backup volumes. Academic account demo seed assumes customer IDs 1 and 2; never reseed arbitrarily populated databases.
- Customer/email uniqueness is not guaranteed by the backend; the identity uniqueness constraint covers issuer+subject. No paging/sorting API currently exists for management lists. Filtering/pagination may be client-side for the small academic dataset, not represented as scalable server pagination. Financial reporting should not pretend JavaScript floating point is an arbitrary-precision accounting ledger.
- Creation of banking customer/accounts is not a payment or financial transaction; the API has no idempotency key for these operations. UI should suppress repeat clicks while pending and avoid silently replaying a failed/uncertain POST. Verify outcome before retry.
- For a future production deployment, explicitly define identity provisioning, uniqueness policy, accounting and reconciliation, central monitoring/audit logging, persistence migration plan, and authenticated encrypted multi-broker infrastructure. Do not relax role checks for convenience.

## Authorization matrix (backend, single role)

| Action | CLIENT | CONSEILLER | ADMIN |
| --- | --- | --- | --- |
| GET /api/customers, /api/customers/{id} | Own resolved record only | Denied | All permitted |
| GET /api/customers/me | Own issuer+subject binding | Denied | Requires existing customer binding (not ADMIN UI contract) |
| POST /api/customers | Denied | Denied | Validated banking record creation only |
| GET /api/accounts, /api/accounts/customer/{id} | Own accounts only | Denied | All permitted |
| POST /api/accounts | Denied | Denied | Validated existing customer and balance/type |
| Personal credit submission/history | Own data only | Denied | Denied |
| Telegram association | Own binding only | Denied | Denied |
| Advisor requests/statistics/decisions | Denied | Permitted within advisor API | Denied |
| GET /api/notifications | Own decision notifications only | Denied | Denied |

No role is implicitly added by the UI. Multi-role tokens authorize the union of roles on the backend; frontend selects a consistent home and shows only actually granted areas. Keycloak realm administration is distinct from the app's ADMIN role.

## Secret and privacy review

Tracked filename check yielded only `.env.example` and `.env.production.example` among environment/private-key-like names. Current tracked text scan for common private key header, GitHub token, cloud access key, Telegram bot token and full compact JWT signatures returned no candidates. Example placeholders, test fixtures, env key names and generated credentials are not evidence of real credentials. Regex scans do not prove absence of secrets in binaries or complete historical Git. Do not print passwords, token payloads, internal machine keys, or real user records in logs/evidence. Existing `.gitignore` excludes local `.env` and `.env.*` except templates, PEM/key files, test/build outputs and generated screenshot directories.

## New test-only coverage

- `Customer-Service/src/test/java/ma/enset/security/customerservice/GestionnaireCustomerTests.java`: admin create and read; reject CLIENT/CONSEILLER creation and invalid data; confirm attempted issuer/subject injection ignored and new record cannot be discovered from an unrelated JWT with same email.
- `ebank-service/src/test/java/ma/enset/security/ebankservice/GestionnaireAccountTests.java`: valid admin account creation reaches mocked customer verification over configured HTTP contract, validates bearer propagation and persisted exact cents, rejects invalid amount/type/ID and unverified customer, rejects CLIENT/CONSEILLER writes.
- These new tests use dedicated in-memory H2 databases, mocked JWT authentication, and a mock Customer-Service HTTP response. They do not claim real Keycloak login/remote backend validation; live browser coverage is separate.
- Existing Java suites were rerun module-by-module from source with JDK21 and Maven offline. Opt-in real PostgreSQL migration/notification tests require separately named disposable DBs; do not point at either existing E-Bank volume. Record skipped/not-run explicitly.
- Python regression: 9/9 passed with the validated MCP image in a temporary network-isolated container, worktree mounted read-only. Uses simulated Telegram Bot API and actual MCP loopback protocol. No external Telegram bot contact occurred. Native Windows Python did not have required packages; no packages were installed.

### Reproduction (PowerShell; no deploy)

```powershell
Set-Location 'D:\E-Bank-Gestionnaire-Review-20261226'
$env:JAVA_HOME = 'C:\Users\pc\.jdks\ms-21.0.9'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$mvn = 'D:\Tools\apache-maven-3.9.16\bin\mvn.cmd'
foreach ($module in @('Customer-Service','ebank-service','gateway-service','credit-service','notification-service','dicovery-sevice')) {
    & $mvn -o -B -ntp -f "$module/pom.xml" test
    if ($LASTEXITCODE -ne 0) { throw "Test failure: $module" }
}
```

Requires previously cached Maven dependencies. Do not set opt-in PostgreSQL migration environment variables unless using a separate disposable test database. Under no circumstances use a production database URL.

```powershell
$root = (Get-Location).Path
docker run --rm --network none --name ebank-gestionnaire-python-tests --memory 384m --cpus 0.75 --entrypoint python --mount "type=bind,source=$root,target=/src,readonly" --workdir /src ebank-mcp-final:source -B -m unittest discover -s telegram-bot -p 'test*.py' -v
```

Requires the existing validated local MCP image; no image pull is required.

## Current execution inventory

- Customer-Service: existing CustomerServiceApplicationTests 4/4 passed; GestionnaireCustomerTests 2/2 passed separately; no failures or skips.
- GatewayServiceApplicationTests: 3/3 passed; no failures or skips. Account Service: EbankServiceApplicationTests 2/2 and GestionnaireAccountTests 2/2 passed; initial test-only static import ambiguity corrected and suite rerun successfully. Credit-service: CreditIntegrationTest 14/14, KafkaProducerConfigurationTest 1/1, TelegramRetentionTest 1/1 passed; PostgreSqlMigrationTest 1 skipped (no separately provisioned opt-in database). Notification-service: NotificationIntegrationTest 4/4 passed; PostgreSqlNotificationTest 1 skipped (no separate opt-in database). Discovery DicoverySeviceApplicationTests 1/1 passed (context startup). Existing non-fatal optional Bean Validation provider warning in discovery startup; no validation endpoints are implemented by discovery.
- Python existing tests: 9/9 passed (simulated Telegram, real local MCP).
- Live browser smoke/regression, full Docker/runtime checks, credentials/volume preservation: tracked in the consolidated release verification; not inferred from this source-level audit.

**Aggregate automated result:** Java 34 passed, zero failures/errors, 2 opt-in PostgreSQL tests explicitly skipped (36 discovered), including all four added tests. Python 9 passed, zero failures. All six Java modules succeeded after correcting the test-only import. Full local test logs reside only in ignored module target directories. No source-level backend authorization or persistence code was changed.

Final change review: tracked diff and new non-log files inspected for high-signal private key/token/JWT signatures; zero matching files, and git diff --check against d825e13 returned success. This is an evidence-limited pattern review, not proof that all secrets are absent.
