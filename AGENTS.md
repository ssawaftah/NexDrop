# Repository instructions

Build NexDrop, a private cross-device file relay. Start with `PROJECT.md`; read `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATA_MODEL.md`, `docs/SECURITY.md`, `docs/IMPLEMENTATION.md`, and `docs/ACCEPTANCE.md`. Use the repository skill `nexdrop-builder` when implementing or reviewing project features. Read the relevant reference docs before changing contracts.

- Keep the monorepo layout in `STRUCTURE.md`. Use TypeScript strict, React/Vite, npm workspaces, Manifest V3, Cloudflare Workers Static Assets, private R2 and D1. Verify compatible current package versions and commit a lockfile. Use the current Cloudflare CLI recommended for new projects; do not mix deployment configuration systems. Record CLI and exact commands in the README.
- Implement working vertical slices, not decorative demos, stub API responses or inert buttons. Mock storage only in explicit local/test mode; clearly mark it. Do not silently change product scope, limits or storage provider. Document necessary changes in `docs/DECISIONS.md`.
- No Telegram storage backend. Do not create accounts, deploy to real cloud, spend money, expose a bucket, or publish an extension without explicit owner authorization. No secrets in git, built clients, logs, URL query parameters (except short-lived scoped download tickets if unavoidable), or example files.
- Do not trust client ownership, MIME type, filename, length, success state, or destination. Validate every boundary. Use parameterized SQL, unguessable IDs, scoped hashed credentials, server-side authorization, HTTPS, restrictive CORS and a private bucket. Implement rate and quota controls before exposure.
- Do not claim E2EE, unlimited storage, zero cost or always-on background execution. MVP uses TLS and private server-side storage; use test data until security checks pass.
- Prefer simple, accessible RTL/LTR UI. Avoid remote executable extension code, broad host permissions, unnecessary tab access and background keep-alive hacks.
- Before completing a milestone run lint, typecheck, unit/integration tests, build, and relevant manual checks where available. Report commands and actual results, skipped tests and blockers. Never fabricate success.
- Update `README.md`, `docs/DECISIONS.md` and `docs/PROGRESS.md` as work proceeds. Preserve user changes; do not delete unrelated files.
