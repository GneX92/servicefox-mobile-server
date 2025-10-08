# Comprehensive Code Review

Date: 2025-10-08
Scope: `src/` runtime code plus key root configs (`package.json`, `tsconfig.json`, lint / prettier, ignore). Tests not deeply scored individually (focus on prod code). Each file is scored (1.0 worst – 10.0 best) across: Security, Performance, Maintainability/Best Practices. Final score is a holistic blend (not a pure average). Recommendations list concrete, actionable changes. No code has been modified per request.

Legend:
- Sev: (H) High risk / priority, (M) Medium, (L) Low, (I) Informational
- Cat: Sec (Security), Perf (Performance), Qual (Code Quality / Maintainability), Ops (Operational / Reliability)

---
## Root / Configuration

### `package.json` — Score: 8.2
Strengths:
- Uses modern Node (>=22.19) + TypeScript 5.9, clear scripts.
- Separation of build vs dev vs start; includes perf/diagnostic scripts.
- Dependencies minimal and appropriate.
Issues / Risks:
1. (M|Sec) Secrets: No explicit dependency scanning / audit script (e.g., `pnpm audit` gating CI).
2. (L|Ops) No `enginesStrict` / toolchain verification script.
3. (M|Ops) Missing `prepare`/`prestart` migration/init guard to ensure SQLite schema present.
4. (L|Qual) No explicit `typecheck` script distinct from build (could speed CI).
5. (M|Sec) JWT secret fallback to `dev-secret` (present elsewhere) should be flagged via documentation/ENV validation script.
Recommendations:
- Add CI step for vulnerability scanning (npm audit / Snyk / osv-scanner).
- Add a runtime config validator (e.g., Zod) executed early.
- Introduce `pnpm run typecheck` and potentially `pnpm run lint:ci` with `--max-warnings 0`.

### `tsconfig.json` — Score: 8.8
Strengths:
- `strict` enabled; modern libs; rootDir/outDir consistent.
- Excludes tests from build output.
Issues:
1. (L|Qual) `skipLibCheck: true` hides some upstream type errors.
2. (I|Perf) Could add incremental + composite for faster rebuild in larger scale.
3. (L|Qual) ModuleResolution Bundler ok, but verify tooling compatibility for Vitest + tsx.
Recommendations:
- Consider `skipLibCheck: false` in CI.
- Add `incremental: true` and commit `.tsbuildinfo` to ignore list (already ignored) — optional.

### `eslint.config.mjs` — Score: 7.5
Strengths:
- Flat config, leverages recommended sets.
Issues:
1. (M|Sec) No security lint rules (e.g., eslint-plugin-security, sonarjs) to catch regex, eval patterns.
2. (L|Qual) No custom rules enforcing import ordering / layering.
3. (L|Qual) Tests fully disable unused var checks (risk of dead code over time).
Recommendations:
- Add security plugin or custom rule set.
- Add rule for explicit return types on exported funcs (consistency) if desired.

### `.prettierrc` — Score: 9.2
Minor improvement only: Document rationale for 100 width.

### `.gitignore` — Score: 8.5
Strengths: Comprehensive, covers db, logs, build.
Issues:
1. (M|Sec) Ignoring `pnpm-lock.yaml` prevents deterministic builds and supply-chain integrity.
2. (L|Ops) Consider ignoring crash dumps (`*.pid`, `*.seed`).
Recommendations:
- Commit lockfile; remove from ignore.

---
## Library Layer (`src/lib`)

### `config.ts` — Score: 7.9
Strengths:
- Central config shaping with typed interfaces; JSON + number parsing helpers.
Issues:
1. (H|Sec) Hard-coded fallback `privateKey: 'dev-secret'` — risk in prod if env misconfigured.
2. (M|Sec) No validation of key lengths (JWT secret minimum ~32 bytes for HS256 recommended).
3. (M|Ops) Silent fallback on parseBool / numbers instead of logging misconfig.
4. (L|Qual) Exposes full config repeatedly (multiple `loadConfig()` calls) — potential repeated env parsing overhead (small presently).
Recommendations:
- Implement singleton pattern + validate once.
- Enforce required vars in production; fail-fast.
- Consider `zod` schema for config.

### `health.ts` — Score: 7.0
Strengths:
- Clear payload composition.
Issues:
1. (M|Qual) Repetition: `if (status=== 'healthy')` & `starting` return same shape; can simplify.
2. (M|Sec) Hard-coded dependency statuses for unhealthy path; may mislead monitoring.
3. (L|Perf) Minimal impact; fine.
Recommendations:
- Parameterize dependency checks or integrate real readiness probes.

### `mysql.ts` — Score: 8.0
Strengths:
- Lazy pool init; TLS support with optional CA; small connection pool prudent.
Issues:
1. (M|Sec) Potential exposure if `cfg.password` empty silently accepted — warn when empty in non-dev.
2. (M|Ops) No pool shutdown hook (onClose) for graceful termination.
3. (M|Perf) Hard-coded `connectionLimit: 4`; consider env override.
4. (L|Qual) Mixed style indentation (ssl line alignment) minor.
Recommendations:
- Add `process.on('SIGTERM')` graceful pool end in server hooks.
- Validate config for production (non-empty credentials) unless intentionally blank.

### `sqlite.ts` — Score: 8.3
Strengths: WAL mode for concurrency, directory auto-create.
Issues:
1. (M|Sec) No file permission hardening (0600) when creating DB directory/files (platform-dependent).
2. (L|Ops) No migration versioning strategy — multiple services adding tables.
3. (I|Qual) Single global instance — acceptable but note for tests isolation.
Recommendations:
- Introduce migrations table or external tool (e.g., better-sqlite3-migrations).
- Provide `init` script (partially exists) guaranteeing schema at startup.

---
## Models (`src/models`)

### `audit-event.ts` — Score: 7.6
Strengths:
- Centralized append method.
Issues:
1. (M|Sec) No sanitization or size limits on `reason`, `user_agent`; potential log/DB bloat.
2. (M|Ops) No index on `ts` for purge performance.
3. (L|Perf) Synchronous writes; consider batching if volume increases.
4. (M|Qual) `purgeOlderThan` does silent deletes — maybe return count.
Recommendations:
- Add index + constraints (length <= N) on text fields.
- Return affected row count from purge.

### `failed-login-counter.ts` — Score: 8.1
Strengths:
- Implements IP hashing; windowing logic straightforward.
Issues:
1. (M|Sec) Timing attack improbable but hashing w/out salt — IP hashed raw (acceptable; could salt to avoid rainbow enumeration across breaches).
2. (M|Ops) No cleanup job for stale rows.
3. (L|Qual) Magic numbers (30 * 60) appear both here and service; centralize constants.
4. (M|Perf) Table can grow if many unique IP/email combos brute force.
Recommendations:
- Add scheduled purge of old windows.
- Add unique partial index maybe; already unique composite — OK.

### `session.ts` — Score: 8.4
Strengths:
- Salted hash for refresh tokens; rotation supported; revocation.
Issues:
1. (H|Sec) No explicit max TTL or expiry pruning logic; revoked/expired sessions accumulate.
2. (M|Sec) No attempt & audit on mismatched refresh token attempts (reuse detection needed here instead of outside).
3. (L|Qual) `device_fingerprint` field unused.
Recommendations:
- Add periodic cleanup of expired sessions.
- Track failed refresh attempts for anomaly detection.

---
## Services (`src/services`)

### `appointments.service.ts` — Score: 7.8
Strengths:
- Clear mapping from legacy schema; retry logic; dedup.
Issues:
1. (M|Sec) No input sanitization though parameters are numeric; OK but ensure parameter binding for all queries (done).
2. (M|Perf) `retry` always retries once blindly; could backoff or classify transient errors.
3. (M|Qual) Large `mapRow` with inline transformation — could extract for testability.
4. (L|Perf) Building `seen` set; OK; risk if large dataset — consider pagination.
5. (M|Ops) Date window logic duplicated with poller; centralize in shared util to avoid drift.
Recommendations:
- Parameterize retry/backoff; classify errors.
- Extract date window logic to helper.

### `audit.service.ts` — Score: 8.5
Strengths: Thin layer, timestamp injection.
Issues:
1. (L|Qual) Consider returning created ID for correlation.
2. (M|Ops) Purge method lacks logging / result count.

### `jwt.service.ts` — Score: 8.2
Strengths: Proper issuer/audience; uses HS256; time-based claims explicit.
Issues:
1. (H|Sec) HS256 with potentially weak shared secret fallback; recommend stronger secret or asymmetric keys (RS256/EdDSA) for multi-service trust.
2. (M|Sec) No clock skew allowance in verification (maybe fine, but 30-60s leeway advisable).
3. (M|Qual) Consider caching TextEncoder output (already done in ctor) good.
Recommendations:
- Enforce minimum secret length; consider switching to Ed25519 / RS256.

### `lockout.service.ts` — Score: 7.9
Strengths: Uses model abstraction.
Issues:
1. (M|Sec) Static thresholds; no config exposure.
2. (M|Qual) `recordFailure` returns model entity but service not documenting usage.
3. (M|Ops) No automatic unlock event logging.

### `password.service.ts` — Score: 8.7
Strengths: Normalizes `$2y$` to `$2b$`; robust compare with try/catch.
Issues:
1. (L|Sec) No configurable bcrypt cost factor evaluation (but verification only). Hash creation absent (maybe intentionally omitted).
2. (I|Qual) Could add timing instrumentation for monitoring.

### `push.service.ts` — Score: 7.4
Strengths:
- Upsert logic; revocation; dry-run support; chunked sends with logging.
Issues:
1. (H|Sec) No rate limiting per user send invocation (risk of notification spam abuse).
2. (M|Sec) Lack of ownership checks when storing token besides userId; no token length/format additional validations (Expo check done though).
3. (M|Perf) Synchronous DB operations inside loops OK for scale now; might batch.
4. (M|Ops) No cleanup of revoked/unused tokens; DB may bloat.
5. (M|Qual) Error handling in `send` swallows exceptions (just warn) — maybe escalate after threshold.
6. (M|Sec) Accepts any platform string unsanitized; potential analytics pollution.
Recommendations:
- Introduce quotas/backoff per user and per token.
- Add periodic purge of tokens revoked > N days.
- Provide metrics (success/failure rates).

### `serviceeinsatz-poller.service.ts` — Score: 7.2
Strengths:
- Persists cursor + detailed snapshot; change classification & deletion detection; push notifications integrated; configurable.
Issues:
1. (H|Sec) No guard against large result sets beyond LIMIT; no adaptive paging => risk missing rows if > batch inserted between polls (gap risk). Need loop until fewer than batch size.
2. (M|Perf) Poll builds large maps; consider memory pressure & streaming/pagination.
3. (M|Qual) Mixed responsibilities: state management, diffing, notification formatting. Hard to unit test.
4. (M|Ops) No metrics: number processed, lag, last poll duration, error counts.
5. (M|Ops) Failure inside user loop (push send) ignored; no DLQ/ retry.
6. (M|Sec) No validation that `techniker` list is constrained; potential broad notifications if legacy returns unexpected data.
7. (L|Ops) No jitter in scheduling -> thundering herd in multi-instance scenario.
Recommendations:
- Implement paging loop until < batchSize returned; track watermark.
- Extract diff + notification logic into smaller pure functions.
- Add metrics + structured logging with counts.
- Add exponential backoff or partial failure handling.
- Add jitter: interval = base ± random(0..X%).

### `session.service.ts` — Score: 8.3
Strengths: Thin wrapper; consistent naming.
Issues:
1. (M|Sec) Lacks guard on extreme session counts (only consumer enforces 20). Could centralize constant.
2. (L|Qual) `matches` just pass-through; possible inline removal.

---
## API Routes (`src/api`)

### `api/server.ts` — Score: 8.0
Strengths:
- Structured initialization; custom request ID; CORS configured; rate limiting; poller lifecycle.
Issues:
1. (M|Sec) CORS `origin: true` reflects all origins (safe for dev; ensure production override).
2. (M|Ops) Missing helmet / security headers (e.g., Fastify helmet plugin) for baseline hardening.
3. (M|Sec) Rate limiting only global RPM; consider per-endpoint or IP-level override for auth endpoints.
4. (M|Perf) Startup setTimeout for state transition hard-coded 500ms — maybe param.
5. (L|Ops) No health dependency injection (e.g., DB connectivity) just static.
Recommendations:
- Add security headers plugin.
- Parameterize startup delay; consider readiness checks of MySQL + SQLite.

### `api/routes/health.ts` — Score: 8.1
Strengths: Simple; state + forced unhealthy support.
Issues:
1. (M|Ops) Always returns static dependency sets; see earlier note.
2. (L|Perf) No caching required, OK.
Recommendations: integrate real dependency pings (DB query, disk write) for readiness.

### `api/routes/auth.ts` — Score: 7.5
Strengths:
- Basic auth, refresh, and session revocation flows.
Issues:
1. (H|Sec) Refresh flow: uses provided `x-session-id` header WITHOUT verifying refresh token hash search (comment acknowledges naive) => replay / enumeration risk.
2. (H|Sec) Refresh token is stored unhashed in memory when passed; rotation uses UUID but no hashing on inbound comparison at API layer (model holds hashed values; good) — but route fails if sid not supplied (returns 401) rather than performing a secure lookup by hashed token.
3. (M|Sec) Lacks brute force lockout integration (lockout service not used here yet). No audit for failures except success event.
4. (M|Sec) No IP hashing or user-agent capture for audit on login (user_agent available but not passed).
5. (M|Ops) Magic numbers: max sessions=20 hard-coded.
6. (M|Qual) Repeated bearer parsing function across routes — centralize middleware.
7. (M|Sec) Missing password timing instrumentation or uniform error messages (currently OK unified) but no backoff.
Recommendations:
- Implement secure refresh: locate session by hashed refresh token (store hash index), verify rotation to prevent reuse.
- Integrate LockoutService for failed logins.
- Add audit for login failures, refresh failures, logout actions.
- Extract auth middleware.

### `api/routes/appointments.ts` — Score: 8.0
Strengths:
- Clean token verification; robust error handling (503 with sanitized msg); parameter validation.
Issues:
1. (L|Sec) Minor duplication of auth logic; unify.
2. (M|Perf) For large lists, could implement pagination (currently window limited in service).
3. (L|Ops) Logging warns but no correlation to user id in failure logs.

### `api/routes/push.ts` — Score: 7.6
Strengths:
- Token registration/revocation; validation of Expo tokens; body validation minimal.
Issues:
1. (M|Sec) Lack of rate limiting per user for register endpoints; potential abuse.
2. (M|Sec) Device token enumeration: GET `/push/token/:token` reveals registration status to any authenticated user (could aid discovery). Consider scoping or removing.
3. (M|Sec) No CSRF concern (API likely pure bearer) — fine, but ensure proper auth.
4. (L|Qual) Repeated bearer parsing pattern.

### `src/index.ts` — Score: 8.4
Strengths:
- Simple bootstrap; logs config.
Issues:
1. (M|Sec) Logs legacy DB host/port (could be sensitive) — redact in production.
2. (L|Ops) No top-level rejection handler (`process.on('unhandledRejection')`).

---
## Tests (High-level observation)
Tests appear to cover: health states, auth flows incl lockout, appointments listing/detail, push, JWT services. Not individually scored but provide decent coverage. Consider adding:
- Negative tests for refresh misuse / replay.
- Poller service tests for deletion detection.
- Push service send path (dry-run and real) with expo mock.

---
## Cross-Cutting Concerns

### Security Summary
Key High-Severity Items:
- Insecure/weak JWT secret fallback (`dev-secret`).
- Naive refresh token flow (session ID reliance, no lookup by hashed token) allows potential token misuse and enumeration.
- Poller batch size without paging may skip changes (data integrity risk -> indirectly security/integrity).
- Open CORS reflection on all origins in production.
Medium Items include lack of lockout integration, insufficient auditing of failures, absence of security headers, and potential notification abuse.

### Performance Summary
Generally lean: simple queries, small pools. Potential bottlenecks: poller missing pagination; push notifications sequential chunk sending (OK scale). Add metrics to identify real hotspots.

### Maintainability & Observability
Repeated bearer parsing & auth patterns. Lack of centralized error codes. Missing metrics (counters, histograms) for critical flows (auth attempts, poll loop duration, push sends). Consider introducing a lightweight metrics module (Prometheus exporter) and structured domain error classes.

---
## Prioritized Remediation Roadmap
1. (Security) Implement robust refresh token rotation & lookup by hashed refresh token (index). Add failure audits. Enforce minimum secret length; remove default secret in production.
2. (Security) Add lockout service integration + audit for failed logins; add security headers & tighten CORS.
3. (Reliability) Add pagination loop to poller to process > batchSize rows; add jitter & metrics.
4. (Security) Centralize auth middleware (bearer parsing + JWT verify) to reduce duplication & mistakes.
5. (Observability) Introduce metrics (Prometheus or OpenTelemetry) + structured logging upgrades (include user/session ids systematically).
6. (Data Hygiene) Add cleanup jobs: expired sessions, stale push tokens, old audit events, failed login counters.
7. (Config Hardening) Add validation schema; fail fast when critical env missing or weak.
8. (Push Hardening) Rate limit registration & send; restrict `/push/token/:token` or require ownership.
9. (Testing) Add tests for refresh rotation misuse, poller deletion notifications, push error paths.
10. (Refactor) Extract shared date window & mapping utilities; modularize poller responsibilities.

---
## Quick Wins (<1 day)
- Remove `pnpm-lock.yaml` from `.gitignore` and commit lockfile.
- Add security headers plugin.
- Add Auth middleware for bearer token extraction & user id resolution.
- Add environment validator (throw if JWT secret length < 32 in production).
- Add session expiration cleanup script.

## Medium (1–3 days)
- Redesign refresh token endpoint (hash index; reuse detection with revocation & audit).
- Enhance poller with pagination & metrics.
- Implement lockout integration in `/login` route.

## Longer-term (>3 days)
- Introduce metrics + dashboards.
- Consider migrating from HS256 to EdDSA or RS256.
- Build unified notification queue abstraction for push events & poller outputs.

---
## Scoring Table (Summary)
| File | Score |
|------|-------|
| package.json | 8.2 |
| tsconfig.json | 8.8 |
| eslint.config.mjs | 7.5 |
| .prettierrc | 9.2 |
| .gitignore | 8.5 |
| src/index.ts | 8.4 |
| src/api/server.ts | 8.0 |
| src/api/routes/health.ts | 8.1 |
| src/api/routes/auth.ts | 7.5 |
| src/api/routes/appointments.ts | 8.0 |
| src/api/routes/push.ts | 7.6 |
| src/lib/config.ts | 7.9 |
| src/lib/health.ts | 7.0 |
| src/lib/mysql.ts | 8.0 |
| src/lib/sqlite.ts | 8.3 |
| src/models/audit-event.ts | 7.6 |
| src/models/failed-login-counter.ts | 8.1 |
| src/models/session.ts | 8.4 |
| src/services/appointments.service.ts | 7.8 |
| src/services/audit.service.ts | 8.5 |
| src/services/jwt.service.ts | 8.2 |
| src/services/lockout.service.ts | 7.9 |
| src/services/password.service.ts | 8.7 |
| src/services/push.service.ts | 7.4 |
| src/services/serviceeinsatz-poller.service.ts | 7.2 |
| src/services/session.service.ts | 8.3 |

Average (unweighted): 8.04

---
## Final Notes
Overall codebase is in good shape for an MVP: strong TypeScript strictness, modular organization, and test scaffolding. Main security focus should be refresh token handling and configuration hardening. Performance risks are modest but poller pagination and observability improvements will future-proof scaling.

End of report.
