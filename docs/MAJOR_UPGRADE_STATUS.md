# Major dependency upgrade — 25 December 2026

The candidate branch review/major-dependency-upgrade is separate from the original demo and tested hardening branch. It was created from 7db5741; the hardened-stack live regression was separately documented in review/security-hardening commit 0c1534e. The live regression applies to that baseline, not this candidate.

## Angular migration

- Angular runtime/compiler 22.3.4; CLI/build 22.3.2; TypeScript 6.0.3.
- Sequential official 20 → 21 → 22 migrations, preserving ZoneJS change detection, eager component rendering and XHR API semantics. No changes to permissions or credit workflow.
- Node 22.24.0 portable binary verified against its official SHA256SUMS (4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366); no global Node install changed. Docker builder and frontend CI pinned to 22.24.0.
- npm ci passed (249 packages); typecheck passed; 10/10 fictional frontend regression tests passed; production build passed (380.18 kB initial, estimated 102.17 kB transfer).
- Full npm audit and npm audit --omit=dev each returned zero vulnerabilities, including a repeat after clean npm ci. Lock SHA-256: 49600999ECE7EF3F4DFCCAD78FF434BBC4A8392252BDAEC1BF6771B7369BD948.
- The previously vulnerable CSS dependencies now resolve css-what 8.1.0 and domutils 4.1.2; glob/minimatch/tar removed from the project dependency tree. No force and no blanket overrides. The audit applies to the project lock, not the bundled package-manager installation, OS or container image.

## Java migration and tests

See JAVA_MAJOR_MIGRATION.md. Spring Boot 4.1.4 and Spring Cloud 2025.1.6, 21/21 Java tests including disposable PostgreSQL/Flyway test, all five Java packages built, OSV query on 229 resolved runtime Maven package/version combinations returned zero matched advisories. This is bounded dependency evidence, not a claim of absolute security.

## Deployment status

The earlier hardened-stack real browser and PostgreSQL restart test passed; original E-Bank demo was restored with its two unchanged fictional credit requests. The major candidate has not undergone a fresh full Docker build and integrated browser test. Do not use the prebuilt review images from the earlier candidate to represent this major revision. Their local overlay remains in the earlier review branch; it is intentionally removed from this candidate to prevent accidentally testing the wrong version.

Use a new Compose project, fresh volumes, a distinct local secrets file with no real Telegram token, and build from this candidate's Dockerfiles (base + hardening + QA overlays). Review Docker resource capacity and obtain approval before any interruption of the original demo. Do not replace current images or publish anything. Production requires real TLS/identity provisioning, operational security checks and base image/JDK/package-manager scanning.

For this project the recommended fallback is review/security-hardening, not an untested production migration. No GitHub push or merge.

**Final integrated update (25 December 2026):** The major candidate 302340b subsequently passed the complete isolated Docker/browser/real Telegram regression. See [MAJOR_LIVE_REGRESSION.md](MAJOR_LIVE_REGRESSION.md). This supersedes the pending integrated-test limitation above. Original demo restored with unchanged exact credit rows; no release/deployment or GitHub operation. Remaining production gates still apply.

**Academic release decision:** NO-GO against the full official assignment because mandatory Kafka publication, notifications service and replay/recovery demonstration are absent. Clean Docker source-build verification is partial (3/8), stopped safely on host disk capacity. See [ACADEMIC_RELEASE_REVIEW.md](ACADEMIC_RELEASE_REVIEW.md). This is distinct from the passed integrated 302340b runtime regression.
