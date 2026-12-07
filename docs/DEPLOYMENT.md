# Deployment and maintenance

## Live deployment

NexDrop is deployed at [nexdrop.idriverjo.workers.dev](https://nexdrop.idriverjo.workers.dev/) on the account’s existing Workers subdomain. The Worker `nexdrop` runs the built PWA and API with D1 database `nexdrop` and R2 Standard bucket `nexdrop-private`. The bucket’s public domain is disabled and it has no custom domains. The D1 primary was requested in Eastern Europe, matching the R2 bucket’s location.

The setup code is delivered privately to the owner. Cloudflare stores its SHA-256 digest in the secret binding `BOOTSTRAP_SECRET_HASH`. Creating the first owner locks initial setup atomically. The legacy `BOOTSTRAP_SECRET` binding is supported for existing deployments.

The Worker accepts only the configured HTTPS origin and exact Chrome extension origin in production. Cloudflare’s rate limiter applies per edge location and uses separate IP and device keys. D1 still enforces transfer quotas and tighter enrollment, upload, reservation, and ticket limits. The Worker runs cleanup every five minutes, and R2 has an eight-day expiry rule for the `transfers/` prefix as a backstop. The app default retention remains 24 hours.

The deployment uses the account’s existing services without a change to its billing configuration. R2 usage beyond the account’s included Standard allowance can incur charges.

## Chrome distribution

The verified ZIP is maintained on the private `chrome-packages` branch and linked from the README. The Checks workflow also rebuilds the extension against the live HTTPS origin after the test suite passes and retains each artifact for 30 days. An unpacked build can be regenerated with `NEXDROP_ORIGIN=https://nexdrop.idriverjo.workers.dev npm run build:extension`.

## Initial provisioning checklist

1. Verify current Cloudflare docs and CLI for new Workers projects (see REFERENCES). Generate and document one supported configuration format, lock dependencies and configure local/staging/production separately. Worker serves built PWA static assets and API under one origin; create D1 and private R2 only after owner authorization. Do not assume existing credentials or account IDs.
2. Configure named D1/R2 bindings (e.g., DB and FILES), setup secret via secret manager, exact allowed extension origin(s), environment and policy limits. No actual secrets in .env.example. Add scheduled cleanup via current supported Cron Triggers and document delay/retry; optional bucket lifecycle safety net chosen with retention constraints.
3. Apply migrations locally, then staging after approval; use test fixture transfers, check quota, cleanup, logs and CORS. Never run local tests against production. Document exact verified commands and rollback limitations (code rollback does not revert data).
4. Build extension and load unpacked from its output directory in chrome://extensions. Record actual extension ID and configure allowed origin. Explain Chrome ID stability and permissions. Do not publish automatically. Install PWA from HTTPS URL on iOS Safari or Android Chrome.
5. Require owner approval for cloud deployment/billing/publication, production smoke tests with harmless data, and a recovery/revocation procedure.

Budget: R2 Standard offers a free usage allowance (verify pricing at implementation); Workers/D1 have separate limits. R2 may require activation/billing setup and usage over allowance may incur charges. App quota of 1 GiB is a guardrail, not a spending cap. Track stored and reserved bytes, request rate and cleanup backlog. Use bounded polling, retention and alerts if available. No guarantee of zero costs.

## Commands after authorization

Provision a D1 database and private R2 bucket in the Cloudflare dashboard. Keep public bucket access disabled. Use the exact HTTPS deployment origin, D1 UUID, bucket name, and Chrome extension ID. Export these non-secret identifiers for the build. Set `CLOUDFLARE_ACCOUNT_ID` if the CLI needs an explicit account.

```sh
export NEXDROP_ORIGIN=https://your-worker.example
export NEXDROP_D1_ID=your-d1-uuid
export NEXDROP_R2_BUCKET=your-private-bucket
npm run build:extension
# Load the extension and read its ID in chrome://extensions.
export NEXDROP_EXTENSION_ORIGINS=chrome-extension://YOUR_EXTENSION_ID

cd apps/web
npx cf auth login
npx cf d1 migrations apply "$NEXDROP_D1_ID" --dir ../api/migrations
npx cf build
npx cf deploy --prebuilt --mode production
```

Generate a 32-byte hexadecimal setup code. Set `BOOTSTRAP_SECRET_HASH` as a Worker secret in the dashboard to the lowercase SHA-256 hash of the code’s ASCII characters. Share the original code privately with the owner, who enters it in the HTTPS app. Remove the secret after successfully setting up the owner. The database independently rejects a second bootstrap. The configuration defaults for D1 and the public origin are build placeholders and must be overridden by actual staging identifiers. Set the Cron trigger if it is absent after deployment. Cleanup runs every five minutes under the current config.

### Owner recovery

Use the Cloudflare account with D1 write access. Back up the database first. Confirm the owner device ID, generate a fresh 32-byte hex token offline, then compute its SHA-256 hash as lowercase hex over the token’s text. Set only the owner row’s `token_hash` to that hash and set `expires_at` to the desired UTC epoch milliseconds within the next 90 days. This invalidates the old token. Load the new `{ token, deviceId }` record into the `nexdrop` IndexedDB database, `device` store, key `session`, on the trusted deployment origin. The plaintext goes only into the controlled browser profile. Reload and revoke any lost member devices. Member devices are normally replaced by revoking and pairing again. Rehearse recovery on an isolated staging database before relying on it.

A Worker code rollback does not roll back D1 schema or R2 data. Keep the schema backward compatible for the rollback window, back up metadata, and check Cloudflare usage and billing before rollout.

The Chrome QR flow requires D1 migration `0002_chrome_qr_pairing.sql` before deploying the Worker. Existing installations can update the unpacked Chrome folder and reload the extension in the same profile.
