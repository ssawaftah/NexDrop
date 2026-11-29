# NexDrop — Product requirements v0.1

## Vision
Choose a file on a phone; find it in the computer's inbox. Reverse the direction without cables, QR scans for every transfer, or opening Telegram. An internet connection is required; peers need not be online simultaneously. This is a temporary relay, not a backup service.

## User and scope
One owner, multiple explicitly paired devices. Private deployment first. Phone client is an installable responsive PWA for iOS Safari and Android Chrome; desktop client is a Chrome Manifest V3 extension. Arabic (RTL) and English (LTR). No public signups, anonymous sharing, social feeds, file editing, or permanent cloud drive in MVP.

## P0 — functional MVP
- One-time owner bootstrap and authenticated device enrollment via QR/link plus explicit approval; revoke devices.
- Multi-select original files via native picker; destination selection, upload progress, cancel/retry, inbox and outbox with honest states.
- Bidirectional file transfer: phone to desktop and desktop to phone; original bytes preserved, filenames sanitized for downloads, no image transcoding.
- Chrome popup inbox badge, desktop notifications (opt-in) and refresh on opening. Durable periodic sync while browser is running; show last successful sync. Chrome closed/suspended and iOS background execution are not guaranteed.
- Explicit save/download; desktop optional automatic download only after opt-in and confirmation of actual Chrome completion. PWA must ask user to confirm saving; browser initiation is not proof of filesystem persistence.
- Send plain text and links as text with copy action; never auto-open or auto-execute received content. Do not automatically read system clipboard. Treat text as a size-bounded UTF-8 payload.
- Per-file results for a batch; use idempotency keys and prevent duplicate download attempts across restarts.
- Private R2 objects, ownership authorization on all routes, lifecycle cleanup, app-level quotas and rate controls.

## Defaults (product policy, configurable)
25 MiB max per file; 10 files per selection; 16 KiB per text payload; 1 GiB total pending/stored logical bytes for the owner; max 5 paired devices; 24-hour retention; 2-minute pairing expiry; 60-second Chrome background polling, immediate fetch on popup open; refresh every 10 seconds while an active PWA inbox is visible. Default automatic download OFF; default delete after verified receipt ON (one selected receiver per transfer). Multi-target fan-out is deferred. Revoke devices immediately, and surface existing transfers to the owner for deletion. Cleanup orphaned uploads and expired content; do not advertise exact deletion time.

## P1 — after P0 validation
Client-side end-to-end encryption with independently reviewed key pairing, ciphertext integrity and recovery/revocation design. Larger resumable/chunked transfers after memory and cost testing; optional share-target on supported platforms (always keep picker fallback); improved foreground realtime; optional Telegram notification integration if compliant. Never imply these are already implemented.

## Success metrics
Two-way transfers of 1 KiB, 1 MiB and 25 MiB without corruption, no duplicate successful saves after retry, no access by revoked/unpaired devices, no active orphaned R2 objects after cleanup retries. Measure notification latency under real browser lifecycle; no fixed delivery SLA. Track quota utilization and cost. No tracking analytics by default.
