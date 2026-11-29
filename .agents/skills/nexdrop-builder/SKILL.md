---
name: nexdrop-builder
description: Implement, debug, test or review NexDrop PWA, Chrome MV3 extension, Cloudflare file relay, device pairing, transfers, storage lifecycle and security. Use for any feature touching this repository's cross-device file workflow.
---
# NexDrop builder

## Workflow
1. Locate repository root and read `AGENTS.md`, `PROJECT.md`, `docs/PROGRESS.md` and the applicable architecture/API/security documents.
2. Inspect existing code and dependency lockfile. Establish a test baseline, then select the next smallest end-to-end milestone from `docs/IMPLEMENTATION.md`. Prefer a functional slice over generating empty modules.
3. Validate current platform capabilities with official docs in `docs/REFERENCES.md`, particularly Chrome MV3 lifecycle, iOS PWA behavior, R2 streaming/limits and Cloudflare deployment tooling. Do not assume SDK APIs or invent config fields.
4. Maintain a shared typed schema for public API requests, responses, errors and state transitions. Validate at runtime on the Worker. Keep platform adapters separate from shared code; isolate R2 behind a narrow storage interface.
5. For every transfer, establish owner and source/target device authorization, enforce byte limits and reservations, stream bounded content, preserve original bytes, expose only scoped authorized download, and handle retries, expiry and cleanup. A completed upload is not a completed download.
6. Test negative paths (expired/replayed pairing, revoked token, wrong destination, quota race, interrupted upload, duplicate receipt, expired ticket, unsafe filename, offline/restart). Ensure failures are visible and never turn into fake success.
7. Inspect UI on phone-size viewport and Chrome popup, verify RTL/LTR, keyboard access, progress/empty/error states and real download actions. No placeholder features marked complete.
8. Run project checks; update docs and report evidence, unresolved security issues and manual validation requirements. Never deploy or use actual credentials without authorization.

## Reference map
From repository root: `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATA_MODEL.md`, `docs/SECURITY.md`, `docs/UI_UX.md`, `docs/IMPLEMENTATION.md`, `docs/ACCEPTANCE.md`, `docs/DEPLOYMENT.md`, `docs/REFERENCES.md`.

## Stop conditions
Stop before production deployment, real data use or billing changes when approvals are absent. If an external dependency is unavailable, continue safe local work and record the blocker. Never bypass browser or service restrictions.
