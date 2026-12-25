# E-Bank customer notifications
Consumes topic ebank.credit.events.v1 (reference as Kafka key). Valid CREDIT_CREATED events are ignored;
only final decisions are persisted. Event fields must be exactly eventId, eventType, reference, ownerKey,
channel, status, occurredAt. Owner keys use the same SHA-256 of issuer, NUL, subject as credit-service.
No amount, reason or customer/profile data is copied. The topic and database remain private, including pseudonymous owner hashes.

PostgreSQL primary key on event ID makes at-least-once delivery idempotent; a transactional insert commits
before the manual Kafka acknowledgement. Conflicting duplicate event IDs and malformed events are rejected with
metadata-only warnings and acknowledged; transient storage failure is retried without acknowledgement, and
a persistent failure can block the affected partition until intervention. No distributed exactly-once claim.

GET /api/notifications?limit=50 (1–100) requires the existing CLIENT Keycloak JWT and returns only
reference, status, channel, occurredAt (ISO UTC instant), newest first with a stable event-ID tie-breaker.
Ownership is derived by authenticated issuer/sub and cannot be chosen by the caller.

Use Java 21 / Maven 3.9.16 and existing pinned Boot/Cloud versions. Run mvn -B -ntp test and package.
Flyway migrates a fresh separate PostgreSQL database. Configure EBANK_NOTIFICATION_DB_URL,
EBANK_NOTIFICATION_DB_USER, EBANK_NOTIFICATION_DB_PASSWORD, EBANK_KAFKA_BOOTSTRAP, EBANK_ISSUER,
EBANK_JWKS, EUREKA_URL; HTTP_PORT defaults to 8059.
Production requires private routes, service-scoped DB permissions, broker TLS/authentication and producer ACLs.
Tests use fictional data, H2 PostgreSQL compatibility, no live broker.

The opt-in PostgreSQL integration test runs only when EBANK_NOTIFICATION_TEST_URL matches
jdbc:postgresql://127.0.0.1:<port>/ebank_notification_test, with EBANK_NOTIFICATION_TEST_USER
and EBANK_NOTIFICATION_TEST_PASSWORD. Use a fresh disposable test database, never a live database.
It verifies Flyway V1, committed rows before acknowledgement, replay idempotency and microsecond
timestamp normalization. The standard test run skips this test when the URL is absent.
