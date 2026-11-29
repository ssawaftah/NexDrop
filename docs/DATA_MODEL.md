# Data model — logical schema for D1 migrations

Create actual SQL migrations during implementation with foreign keys/indexes, parameterized statements, server UTC timestamps and constraints. Avoid storing raw credentials, file contents or secrets in D1.

| Entity | Fields (illustrative contract) |
|---|---|
| owners | id PK, created_at, bootstrap_completed_at |
| devices | id PK, owner_id FK, label, platform, role, token_hash UNIQUE, created_at, last_seen_at, revoked_at, token_expires_at |
| pairings | id PK, owner_id, creator_device_id, invite_hash UNIQUE, claim_hash, claimant_label/platform, confirmation_code, status, expires_at, approved_at, consumed_at |
| transfers | id PK, owner_id, source_device_id, destination_device_id, kind, original_name, mime, declared_bytes, actual_bytes, object_key UNIQUE, status, attempt_id, created_at, expires_at, ready_at, receipt_at, delete_after_receipt, deleted_at, error_code |
| idempotency | source_device_id, key, request_digest, transfer_id, expires_at; composite unique key |
| quota | owner_id PK, reserved_bytes, stored_bytes, updated_at (maintain with atomic checked updates) |
| download_tickets | ticket_hash PK, transfer_id, receiver_device_id, expires_at, revoked_at |
| cleanup_jobs | transfer_id PK, attempt_count, next_attempt_at, last_error_code, lease_until |

Index owner/device lookups, `(destination_device_id,status,created_at,id)`, source outbox, expiry and cleanup due. Restrict sensitive operational logs. Bound metadata retention (suggest 7 days for non-content tombstones, then purge; no filename after deletion unless user opts in). Never store bearer token or invite plaintext in server logs.

## State machine
`reserved → uploading → ready → acknowledged → deleting → deleted`.
`reserved/uploading/ready/acknowledged → expired or canceled → deleting → deleted`. Terminal error may lead to cleanup/retry. `acknowledged` retains object until TTL when auto-delete disabled. Transition conditions must prevent duplicate quota changes. An upload retry from failed attempt must safely reconcile/delete prior object before reusing or replace with a new attempt key; stale attempts must never win. Receiver must not see incomplete uploads. Expiration excludes content from download even if bytes remain physically in bucket. Count stored/orphaned bytes until deletion verified; reconcile reservations and actual storage safely.
