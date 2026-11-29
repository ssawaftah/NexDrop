# Architectural decision log

| ID | Decision | Reason | Status |
|---|---|---|---|
| D01 | Private R2, not Telegram storage | Reliable supported storage and bot terms constraints | Proposed baseline |
| D02 | D1 metadata; Worker + Static Assets | Minimal infrastructure, same-origin PWA API | Proposed baseline |
| D03 | Single owner, scoped devices, one receiver per transfer | Simpler authorization, quota and receipt semantics | Proposed baseline |
| D04 | 25 MiB/1 GiB/24h defaults | Bounded first version, temporary relay | Proposed baseline |
| D05 | Background polling, not guaranteed realtime | Chrome lifecycle and mobile constraints | Proposed baseline |
| D06 | E2EE deferred to explicit P1 | Requires reviewed cryptographic and download design | Proposed baseline |
| D07 | NexDrop temporary name | Naming not yet approved or availability-checked | Proposed baseline |

Append dated decisions as implementation proceeds, including changed alternatives and consequences.

## Implementation decisions

- Kept npm workspaces on Node 24, React and Vite. The root lockfile pins the Cloudflare CLI 1.0.0-rc.6 and Vite integration 2.0.0-rc.6. The latter recognizes the typed `env` binding field. The sole deployment configuration is `apps/web/cloudflare.config.ts`. Miniflare applies the same SQL locally and supplies workerd, D1, and R2 without cloud access.
- The installation is represented by the D1 singleton owner. Atomic conditional inserts reserve quota by counting all nondeleted rows, including bytes awaiting cleanup. A source-scoped unique idempotency key stores a digest in the transfer row. A second cap of 2,000 nondeleted records protects against tiny-object abuse. The first API migration defines the indexes and state constraints.
- Uploads use an isolated R2 key for each attempt, a 120-second stream timeout, and a five-minute D1 lease. A stale attempt cannot make its object ready after its lease ends. Cleanup retries with backoff, keeps bytes charged until deletion, and sweeps aged orphan keys page by page. A short-lived Chrome content ticket is released only to the receiver and checked against current receiver validity at redemption.
- PWA bearer credentials are in IndexedDB and usable by same-origin code. CSP and a static-only service worker reduce exposure. Chrome keeps credentials in trusted extension contexts. Device credentials expire after 90 days. Recovery for the owner requires D1 and browser administration.
- Empty files are rejected. Pending upload files remain in memory while the client is open. Reopening shows server history, but an interrupted upload after closing requires selecting the file again. Chrome records a download before handing it to Chrome and reconciles using the native download ID or short-lived ticket URL. The PWA records browser initiation and asks for explicit confirmation.
- Chrome’s automatic download option is off by default and limited to an allowlist of photo, audio, video, PDF, and plain-text extensions. Chrome’s host permission grammar grants the selected scheme and hostname across ports. The extension runtime still uses exactly the configured origin and port.
- Static assets are served through the Worker to apply CSP consistently. Invocation logs and traces are disabled for this Worker because ticket URLs contain short-lived bearer capabilities. Application error messages carry random request IDs and omit input and URLs.

## Live deployment decisions

- The live deployment uses the account’s existing `workers.dev` subdomain, an Eastern European R2 Standard bucket with public access disabled, and a D1 primary requested in the same region. An eight-day R2 lifecycle rule removes aged transfer objects if the scheduled cleaner falls behind.
- Cloudflare’s native edge rate limiter gates production API requests and replaces per-request D1 counter writes for authenticated reads. D1 retains the narrower mutation limits and atomic quota tests. The production Worker checks the requested URL against the configured HTTPS origin.
- The Chrome package embeds a public manifest key to preserve its ID across unpacked directories. The verified ZIP is kept on a separate private GitHub branch for an immutable download link. Checks also uploads later successful production builds with a 30-day retention period. A future store listing would use its assigned identity and a corresponding origin allowlist entry.
- Cloudflare holds only a SHA-256 digest of the new one-time setup code. The existing raw secret mechanism remains available for local and earlier deployments. Production smoke tests use a separate temporary code and synthetic devices, then the installation is reset for its owner.


### Scan-to-pair for Chrome

The owner’s deliberate scan authorizes a pending Chrome request. The short-lived QR contains a separate capability from the Chrome device token. D1 uses the request ID as the device ID to enforce one activation and check the active-device limit in the same statement. The Chrome package uses its existing stable ID. The owner scanner decodes frames locally with jsQR and can read an image when the camera is unavailable.
