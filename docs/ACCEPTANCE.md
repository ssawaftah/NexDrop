# Acceptance and verification checklist

| ID | Case | Expected |
|---|---|---|
| A01 | Owner bootstrap twice | First succeeds; second rejected atomically |
| A02 | Pairing approved, wrong code, expired/replayed invite | Valid flow pairs once; wrong/expired/replayed rejected |
| A03 | Revoke device during polling/download | Subsequent protected requests denied; no new ticket redemption |
| A04 | Phone → Chrome and reverse, 1 KiB/1 MiB/25 MiB | Exact bytes/digest equal, correct name, real receiver state |
| A05 | Multiple files and text/links | Per-item progress, partial failures visible, plain text copy only |
| A06 | Empty, oversized, incorrect length and quota race | Defined empty-file policy; invalid payload rejected; quota never exceeded |
| A07 | Interrupt upload/retry; duplicate create | No incomplete ready object; idempotent replay; cleanup eventually reconciles |
| A08 | Wrong owner/device/guessed ID | No unauthorized metadata/content access |
| A09 | Untrusted filename, MIME, HTML, script | Safe attachment name; no execution or unsafe inline preview |
| A10 | Chrome restart/service worker suspend | Reconcile badge/download mapping; no unintended duplicate saves; alarm restored |
| A11 | Chrome download interruption vs completion | Only completed transfer triggers receipt; failed download retryable |
| A12 | PWA browser download | Explicit save confirmation, no automatic success claim |
| A13 | Expiry, repeated receipt and delete failure | Access blocked promptly; idempotent state; cleanup retries, quota accurate |
| A14 | CORS/CSRF/token replay/ticket expiry | Unauthorized requests denied; origin policy correct; no secrets in logs |
| A15 | PWA offline/reopen, install | Offline shell only, no private cache; recovery and actual install validation |
| A16 | Accessibility RTL/LTR and layout | Correct direction, keyboard, focus, screen labels, narrow viewport |
| A17 | Build + static assets + extension | Local builds succeed; Load unpacked works, no remote JS |
| A18 | Cost/limits | Quota enforced; requests measured; no paid resource automatically created |

Unit: schemas, state transitions, safe filenames, byte limits and retry helpers. Integration: D1 and R2-compatible local runtime, auth and races, cleanup and ticket scope. E2E: real browser contexts and representative devices when available. Store binary fixtures generated locally, no private photos. Record test command, result, environment and date for each. Manual cases not run must be explicitly labeled unverified. Release only when blockers resolved; no E2EE claim for P0.
