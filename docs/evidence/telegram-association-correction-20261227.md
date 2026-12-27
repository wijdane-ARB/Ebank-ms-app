# Telegram association incident — 2026-12-27

Scope: isolated ebank-spring-ai-qa only (14500/28500). Reported symptom: Angular showed associated, while Telegram returned to initial linking/welcome state. Manual testing paused. No association was revoked or recreated.

## Evidence before patch
- PostgreSQL: two association rows with populated Telegram IDs, four credit requests. Both IDs resolved via the legacy Credit Service endpoint (HTTP 200 LINKED), AI-only Credit Service binding endpoint (HTTP 200 LINKED, binding present), and actual MCP telegram_binding (ok, binding present). Values and identities excluded.
- Both real bot and MCP container endpoints used credit-service:8058 on the same isolated mcp-plane, and the bot/credit, bot/agent, agent/MCP, MCP/credit, and legacy keys matched in memory; no values were emitted.
- A new diagnostic cancellation session through the actual Java agent returned HTTP 200 CANCELLED for both existing identities. This is a no-write probe, not a Telegram user demonstration.
- Historical logs: no actual HTTP403 line was recovered in MCP or Credit Service logs; bot had no logs, MCP access logs disabled and Java diagnostics insufficient. Numerical 403 occurrences in timestamps were not HTTP statuses. The exact original user update cannot be reconstructed.
- Reproducible code defects: /start unconditionally discarded both local conversations and prompted a linked user to re-associate; generic authorization errors were interpreted as unlinked; the agent collapsed all unsuccessful binding-tool results into HTTP403. A malformed link response could also look unlinked.

## Corrections
- Linked /start (including stale deep links) keeps the association and active dialogue; no redemption requested. Explicit missing/pending statuses remain distinct from malformed responses.
- 401/403 in legacy and AI operations recheck the authoritative link endpoint before presenting an unlinked message; otherwise a service authorization/error message is shown. A rejected chat does not discard the existing session solely for 401/403. Confirmation buttons remain non-replayable and writes still require explicit confirmation.
- MCP returns not_linked only for genuine UNLINKED status, and agent maps only that binding result to 403; other binding failures are service failures. Malformed binding does not grant access. Scoped secrets, binding validation and confirmed-write gates unchanged.
- Sanitized stage logging (no IDs, tokens, request payloads, or message content).

## Verified after patch
- Python bot: 24/24, MCP: 8/8, agent: 40/40 in Docker source build. All tests fictional/offline except the subsequent explicitly identified live read-only probes.
- Recreated only bot, MCP and agent under the dedicated QA Compose project; one dedicated polling container, 14 running steady services and Kafka init exited 0.
- Exact running image IDs:
  - Agent sha256:24ea3b9d13944e317042c60769846443453a41f9753c501f4cac9c0de1f35db6
  - MCP sha256:6d7c0543c2a9fe0df3dd51e07ec8c6766aa5b2c4cf388a233cb7e99b272ce2bc
  - Bot sha256:9634a694d6958971c8b9ff7d1caeca532e43a31bc41b5f359f7e03665b79b2b4
- Two persisted associations verified using the actual bot handler with local reply sink, genuine /status MCP read, and actual Java agent binding HTTP200; fictional unlinked ID rejected HTTP403. No external Telegram message sent by these probes.
- Full-table private fingerprints before and after restart matched for associations, credit requests and notifications. QA and official Angular HTTP200. No official container changed.
- Remaining: user-driven real QA Telegram response and complete write/decision/Kafka/notification workflow on these exact images; prior live reports for older image digests remain historical. Do not claim a completed Telegram demo yet.
