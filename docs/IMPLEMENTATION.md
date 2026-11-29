# Implementation milestones

1. Foundation: inspect platform docs; select pinned Node LTS/package versions; npm workspaces and shared runtime schemas; strict TS, lint, test and build scripts; local cloud emulator or explicit test adapter. Add CI without deploy. Document current Cloudflare CLI choice and config.
2. API/security: D1 migrations, owner bootstrap, auth, device listing/revocation and pairing approval, exact origins, limits and tests. No real credentials.
3. Transfer vertical slice: reservation and idempotency, stream R2 adapter/test double, state machine, receiver inbox, authenticated downloads, receipts, cleanup and quota reconciliation; test integrity and negative cases.
4. PWA: install manifest/icons, offline shell, pair, send/receive original files and text, selection/progress, error/retry and RTL/LTR. Test mobile viewport and actual browsers where available.
5. Chrome extension: manifest V3, packaged popup/options/background, alarms and checkpoint persistence, notifications/badge, tracked downloads and optional auto-download. Validate unpacked build, restart, interruption and dedupe.
6. Integration/release: run checks and cross-client transfer scenarios, fix defects, update docs with exact commands and evidence, review costs/security. Do not deploy without authorization. Treat E2EE and large resumable files as P1 after explicit request.

Expected root npm scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `test:integration`, `test:e2e` (or document actual equivalents). Provide deterministic fixtures, no paid integration dependency. Use actual test output and mark manual cases not executed. No fake CI green badges.
