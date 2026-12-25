# Java major dependency migration (review only)

Date: 2026-12-25. Base commit: `7db5741a902822ba86c0eb9e9ff04af792e167e8`. Candidate branch: `review/major-dependency-upgrade`.

## Decision and scope

Spring Boot 3.5.16 and Spring Cloud 2025.0.3 are the last publicly available patches in the earlier generation and are out of OSS maintenance. Its validated review branch remains usable for a local educational demonstration, but the remaining Spring/Reactor advisories require a supported framework generation. The candidate separates the migration from the validated original checkout, preserving history and deployment rollback. No changes were pushed, merged or deployed. Existing migrations, test assertions and domain behavior were preserved.

| Component | Candidate verified in Maven runtime inventory |
|---|---|
| Spring Boot | 4.1.4 |
| Spring Cloud BOM | 2025.1.6 (Gateway and Context 5.0.6) |
| Spring Framework / Security | 7.0.12 / 7.1.4 |
| Reactor Core / Reactor Netty HTTP | 3.8.10 / 1.3.10 |
| Jackson | 3.1.9; 2.21.9 retained transitively where needed |
| Hibernate ORM / Flyway | 7.4.18.Final / 12.4.0 |
| Netty / Tomcat | 4.2.22.Final / 11.0.30 |
| SpringDoc | 3.2.1 |
| Java target | 21, unchanged |

Dependencies now use technology-specific MVC/WebFlux/security/Flyway/REST client starters as required by Boot 4 modularization. MVC test imports follow the new package. Boot 4 BOM supplies the new compatible Jackson, Netty, Tomcat and other platform libraries; only verified compatible security overrides retained. The critical strict monetary and integer duration validation regression passed without changing its rules.

Official references:
- https://spring.io/blog/2026/06/25/spring-boot-3-5-16-available-now/
- https://github.com/spring-cloud/spring-cloud-release/wiki/Supported-Versions
- https://spring.io/blog/2026/12/18/spring-cloud-2025-1-6-has-been-released/
- https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide
- https://springdoc.org/faq.html

## Java toolchain and images

Host verification used Oracle Corporation Java SE 21.0.9 LTS (2025-10-21), Runtime/HotSpot build `21.0.9+7-LTS-338`, x86_64, and Apache Maven 3.9.16; the system Java installation was not changed. The five Java Dockerfiles now reference official Java 21.0.13.1+2 digest-pinned JDK/JRE Jammy images. The official Adoptium November 2026 security release addresses CVE-2026-114938. The Maven 3.9.16 distribution is copied from a pinned official Maven image into the patched JDK stage without executing its older JDK. No image was pulled or built for this migration; a subsequent Docker regression must confirm actual runtime Java versions, base-image vulnerabilities and connectivity before promotion. Maven/JDK host tests do not prove the Docker deployment.

- https://adoptium.net/news/2026/11/eclipse-temurin-8u514-110331-170211-210131-25051-27011-available/
- https://hub.docker.com/_/eclipse-temurin
- https://hub.docker.com/_/maven

## Verification results

Tests used the separate review worktree, fictional/mock inputs, in-memory H2, disabled Eureka discovery registration, and bounded JVM memory. The PostgreSQL migration test was deliberately run separately with a uniquely labeled disposable PostgreSQL 17.9 container, bound to a dynamically assigned local loopback port with tmpfs data and no shared volumes. The container was stopped after the test; existing project containers and data were untouched.

| Test module | Passed | Failed |
|---|---:|---:|
| Customer-Service | 4 | 0 |
| credit-service H2/retention | 11 | 0 |
| ebank-service | 2 | 0 |
| dicovery-sevice | 1 | 0 |
| gateway-service | 1 | 0 |
| root module | 1 | 0 |
| PostgreSQL migration | 1 | 0 |
| **Total** | **21** | **0** |

The PostgreSQL test verified Flyway schema history versions 1 and 2 (`success=true`) and Hibernate schema validation. This proves clean disposable schema migration, not production-data upgrade or rollback. Do not run the migration test against an existing database.

To repeat the host suite from the candidate checkout (PowerShell, with JDK 21, Maven and no live service credentials):

```powershell
$env:EBANK_DISCOVERY_ENABLED = 'false'
$env:MAVEN_OPTS = '-Xmx512m'
Remove-Item Env:EBANK_MIGRATION_TEST_URL -ErrorAction SilentlyContinue
mvn -B -ntp -f credit-service/pom.xml test '-Dtest=CreditIntegrationTest,TelegramRetentionTest' '-DargLine=-Xmx512m'
foreach ($module in @('Customer-Service','ebank-service','dicovery-sevice','gateway-service','.')) {
  mvn -B -ntp -f "$module/pom.xml" test '-DargLine=-Xmx512m'
  if ($LASTEXITCODE -ne 0) { throw "$module failed" }
}
```

## Dependency advisory evidence

An OSV querybatch on the union of six **resolved runtime/compile-scope** Maven inventories (not Maven POM declarations alone) identified 229 distinct group/artifact/version coordinates and **zero matching known affected versions** on 2026-12-25. This is a point-in-time dependency scan; it does not prove absence of all vulnerabilities, does not scan OS packages, Java runtimes, frontend dependencies, build plugins, or test-only packages, and does not replace live authorization, network or deployment checks.

Each original inventory was generated with `mvn -B -ntp -f <module>/pom.xml dependency:list -DincludeScope=runtime -DoutputFile=target/major-dependencies.txt`. SHA-256 of the generated inventories:

| Module | SHA-256 |
|---|---|
| credit-service | A5B31856A6D2924506579EAF741E290ACA7366C3DCCCFB5D8F56BA918223E2A6 |
| Customer-Service | 7E228037E88DDBC3776F4CD815D238D0673601E0482A37614363EBF795CDFCBA |
| dicovery-sevice | 35C04E95244C9849265A0ED0D448BEE64F666CCE4D11B756C09515D85C98CCFD |
| ebank-service | 66CE178D9804CCF753C9A2915FC9C501491C01678A020C3D623D570A86C3022A |
| gateway-service | C335F7D013394E3BEFB8B620D9F49AE5153AC748077D00F240F22548DF6850E3 |
| root | A3B88F2740AC08BAC0A6955483312393F0D946D9D0FF108169C530CF26FDCA71 |

Reproduce by extracting each `groupId:artifactId:jar[:classifier]:version:scope` coordinate, keeping compile/runtime scopes, deduplicating the `(groupId:artifactId,version)` pairs, and POSTing `{"queries":[{"package":{"ecosystem":"Maven","name":"groupId:artifactId"},"version":"version"},...]}` to https://api.osv.dev/v1/querybatch. Compare each response position to the corresponding query; report package-version matches separately from applicability.

## Remaining release gates

1. Build and inspect the five versioned candidate Java images, including `java -version`, with the patched pinned JDK and JRE; check resource budgets and image/OS advisories.
2. Launch a separate Docker stack on isolated loopback ports and with disposable test volumes. Verify discovery registration, gateway routing, Keycloak audience/issuer/expiry and denial cases, Angular/Telegram credit submission and advisor decisions, persistence and migrations. Do not treat context tests as full integration proof.
3. Verify versioned backup/rollback and existing-schema compatibility without writing to the original database. Keep original validated branch and images untouched until review approval.
4. Upgrade the local host JDK separately (do not overwrite unrelated installations). Obtain an authentic signed/checksummed distribution. Re-run the suite with the patched runtime.
5. No GitHub push or merge before review.

## Packaged Java review artifacts

After the successful tests, all five service JARs were packaged with `mvn -B -ntp -f <module>/pom.xml package -DskipTests`. Generated JARs remain under ignored `target/` directories; no credentials or raw data were added by the packaging step. The following checksums identify these review artifacts, not deployed containers.

| Relative JAR path | Size (bytes) | SHA-256 |
|---|---:|---|
| `credit-service/target/credit-service-1.0.0.jar` | 87159952 | 8A53057AC8FFB955AAFA015DDA6BF58C0CEB097EB37439AAC0DE56FF2C3E4F2C |
| `Customer-Service/target/Customer-Service-0.0.1-SNAPSHOT.jar` | 87431914 | 273FEEE26866F98865EC67BC0B1C7E62473B6D05917D03A508095D6024B52ED3 |
| `ebank-service/target/ebank-service-0.0.1-SNAPSHOT.jar` | 87633030 | B2236DE29285D7C94A7CA4E677C141FB4DED3EC732203C53C412CF8A672B09D4 |
| `dicovery-sevice/target/dicovery-sevice-0.0.1-SNAPSHOT.jar` | 57771736 | 535E3DC0D8609B31725B32D93300BDCBF1927202A29E18B1B7AAB0B9200A7BEE |
| `gateway-service/target/gateway-service-0.0.1-SNAPSHOT.jar` | 66791992 | A5B9F888815D972FFAD4BF6BEAAAC8EE53D5FC0EE84797B1BBAD7F4D79833C95 |

Free space after packaging: D: 7.24 GiB, compared with 8.30 GiB before the migration work. No original artifacts or containers were removed.

**Runtime verification update:** The five artifact-based Java runtime images for 302340b were built with and verified to run the pinned Temurin 21.0.13.1+2 runtime. The subsequently executed isolated major-version Docker/browser/real Telegram test passed; see [MAJOR_LIVE_REGRESSION.md](MAJOR_LIVE_REGRESSION.md). Full source multi-stage Docker build and OS/base-image audit were not repeated.
