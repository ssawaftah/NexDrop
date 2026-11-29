# Architecture

```mermaid
flowchart TD
    P[Phone PWA] -->|HTTPS| W[Cloudflare Worker API + Static Assets]
    C[Chrome MV3 Extension] -->|HTTPS| W
    W --> D[(D1: devices, transfers, events, reservations)]
    W --> R[(Private R2: file bytes)]
    J[Scheduled cleanup] --> D
    J --> R
```

## Components
Web PWA: same-origin API and static assets, installable manifest, offline shell only, mobile picker, active upload progress and inbox. The service worker must never cache API responses, private files, tokens or personalized HTML. Chrome: bundled popup/options and event-driven background service worker, chrome.storage for scoped device credential and sync checkpoints, chrome.alarms and notifications, chrome.downloads for verified auto-download events. No content scripts or tab access required. Allow only the configured HTTPS origin in host permissions.

Worker: one auth and authorization layer, typed route validation, D1 queries and a `StorageProvider` abstraction (put bounded stream, get stream, head, delete). Implement R2 in production and a test double only in explicit tests. Keep bucket private, no public r2.dev endpoint. Stream file bodies through Worker for bounded MVP; check current body/CPU/memory/runtime constraints. Don't buffer all server-side or proxy unsupported sizes. For large future transfers use separately reviewed multipart design with scoped access.

## Transfer sequence
1. Source selects a paired destination and sends metadata to reserve bytes using idempotency key. Worker validates and assigns opaque transfer/object ID and expiry.
2. Source PUTs bounded bytes to authenticated upload route. Server measures actual bytes (must equal reserved size), validates deadline, writes private object and only transitions to ready after successful write. On failure release reservation or schedule reconciliation; never notify ready for an incomplete object.
3. Receiver syncs inbox and receives new ready transfer IDs. Desktop background alarms typically poll every minute, with immediate refresh on popup; delays are possible. PWA polls only while visible and refreshes on visibility/network regain. Use cursor or stable pagination and dedupe.
4. Receiver fetches content through authenticated API. Desktop automatic download can use a short-lived scoped ticket for chrome.downloads when necessary; observe `onChanged` complete/interrupted states and persist download ID mapping. Manual downloads on desktop should use the same tracking when possible; on PWA require explicit user confirmation after browser save initiation. Never acknowledge mere HTTP 200 or initiation.
5. Receipt changes status to acknowledged. If configured, cleanup deletes object and only marks deleted once confirmed or missing. Otherwise keep until TTL. Expiry/cancellation stops authorization immediately; scheduled cleanup retries physical deletion. Retain minimal metadata tombstones for dedupe for a bounded period.

## Reliability
D1 and R2 are not a single transaction. Use atomic conditional state changes and quota reservation in D1, explicit reconciliation for object written but state not updated, upload attempt ownership and stale locks. Prevent concurrent overwrite and double receipt; separate logical expiry from object deletion. Audit orphaned objects with a bounded periodic sweep. Never issue an object key from an untrusted filename. No infinite retries; bounded exponential backoff and visible error states.

## Cost
Start with private single-user limits and no background requests when unpaired. Batch inbox updates, use indexed queries, no per-file polling. Monitor request and storage usage; free tier is not a guarantee of no billing. Use R2 Standard if appropriate and check current pricing and lifecycle semantics. No Telegram storage implementation; optional compliant notification-only integration later.
