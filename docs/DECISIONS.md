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
