# Proposed API contract v1

Base `/api/v1`. JSON unless otherwise noted. All mutations validate content type, schema and allowed origin; authenticate with `Authorization: Bearer <device-token>` except explicitly listed bootstrap, pairing claim and scoped ticket content. IDs opaque random. Dates ISO 8601 UTC, sizes integer bytes, pagination bounded (default 25, max 100). Never expose storage keys or token hashes.

| Method and path | Purpose / authorization |
|---|---|
| GET /health | Public minimal liveness, no secrets or diagnostic details |
| POST /bootstrap | One-time high-entropy setup secret; create owner device; disabled permanently after successful bootstrap |
| GET /devices | List owner's active devices |
| PATCH /devices/:id | Rename device (owner-authorized) |
| DELETE /devices/:id | Owner revokes device; owner bootstrap device cannot be silently lost |
| POST /pairings | Authenticated owner-authorized device creates random one-time invite |
| POST /pairings/claim | New device supplies invite secret in body, label and claim context; receive scoped temporary claim credential |
| POST /pairings/:id/approve | Creator/owner approves matching pending claim after verification |
| POST /pairings/:id/exchange | Claim credential exchanges approved claim for a device token once |
| POST /transfers | Source reserves transfer for one active destination (Idempotency-Key required) |
| PUT /transfers/:id/content | Source only, binary body, exact declared byte count, bounded streaming |
| GET /transfers?direction=inbox&cursor=... | Device-filtered paginated inbox/outbox including states; active receiver only for inbox |
| GET /transfers/:id/content | Authorized destination only, ready/not expired; attachment response |
| POST /transfers/:id/download-ticket | Destination only; optional Chrome downloads adapter |
| GET /download/:ticket | Scoped short-lived opaque bearer ticket; content only, no referrer/caching/logging of ticket |
| POST /transfers/:id/receipt | Authorized destination, idempotent explicit confirmed receipt |
| DELETE /transfers/:id | Authorized source or destination; logical cancellation + cleanup; no unauthorized global deletion |

## Create example
```json
{"destinationDeviceId":"opaque-id","kind":"file","name":"photo.jpg","mime":"image/jpeg","sizeBytes":102400,"deleteAfterReceipt":true}
```
Return `201` with `id`, `status`, `expiresAt`, `maxBytes`, not a public object URL. Identical idempotency replay returns original transfer; different payload with same key returns 409. `kind` is `file` or `text`; text is UTF-8, treated as attachment/escaped text, 16 KiB cap. Keep destination and cleanup policy immutable once created. Text uses same upload lifecycle and copy confirmation.

## Error contract
```json
{"error":{"code":"QUOTA_EXCEEDED","message":"Storage quota exceeded","requestId":"opaque-id"}}
```
400 malformed, 401 missing/expired/revoked credentials, 403 unauthorized (or 404 to hide unrelated resource existence), 404 missing, 409 state/replay mismatch, 410 expired where safe, 413 payload too large, 429 rate-limited with Retry-After, 503 retryable infrastructure failure. Localization on clients using stable error code; never leak raw SQL or stack traces.

## Download tickets and state
Prefer authenticated fetch; use a ticket only if Chrome downloads integration needs it. Generate random high-entropy ticket, store hash, bind to transfer and current receiver credential, allow short bounded reuse for expected browser retry/range behavior, expire in <= 5 min; recheck revocation/expiry on each request. Do not put permanent credentials in URLs. A ticket is a bearer capability until expiry; redact it from logs and telemetry. Support full downloads first; implement ranges only with correct semantics and tests. Return Content-Disposition attachment, application/octet-stream for untrusted files, nosniff, no-store and no-referrer. API response never means the file was saved locally.

## Implemented additions

- `GET /pairings` returns the creating device’s active invitations with pending comparison codes. `GET /policy` returns the configured file and owner byte limits, retention hours, and current logical usage.
- `GET /transfers?direction=owner` lets the owner locate transfers involving inactive devices for deletion. `status=ready` on the inbox is used for periodic polling. The inbox does not list partial uploads.
- Create accepts an optional UUID `batchId`. The clients set one for each selection and D1 enforces a maximum of ten reservations for each source and batch ID. A request without a batch ID creates a standalone transfer.
- Empty payloads are rejected. Conflicting idempotency keys return 409, and inactive destinations return 404. The upload body uses `application/octet-stream`; the Worker validates UTF-8 for text while streaming.


## Scan-to-pair for Chrome

| Method and path | Purpose |
|---|---|
| POST /chrome-pairings | An unpaired Chrome client submits its label and the SHA-256 digest of a locally generated device token. Receives a device ID, separate scan token, and expiry. |
| POST /chrome-pairings/scan | The authenticated owner web app submits the scan token to register the Chrome member atomically. The QR is valid for two minutes and each request can register only one device. |

Chrome holds its original device token in trusted extension storage and checks `GET /devices` to enter the existing session flow when the owner approves the request. A public QR can authorize a pairing only when scanned inside the authenticated owner app. The scanner verifies the relay origin, keeps images on the phone, and never opens a URL from a scanned frame.
