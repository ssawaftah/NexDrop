# Progress

The repository now contains a working local P0 implementation: shared TypeScript contracts, Worker API and D1 migration, private R2 adapter and cleanup, mobile PWA, Manifest V3 extension, automated checks, and a reproducible npm build.

## Verification on 29 November 2026

| Command | Environment | Result |
|---|---|---|
| `npm run lint` | Node.js 24 | Passed |
| `npm run typecheck` | Strict browser and Workers TypeScript configs | Passed |
| `npm test` | Node.js 24 | 2 tests passed for schema limits and safe filenames |
| `npm run build` | Vite and Cloudflare CLI | Built local PWA, unpacked extension, and Cloudflare Worker with static assets |
| `npm run test:integration` | workerd through Miniflare with local D1 and R2 | 4 tests passed covering atomic bootstrap, pairing and replay, unauthorized access, exact CORS, ticket expiry and revocation, size and UTF-8 validation, quota races, lease recovery, the 10-file batch limit, idempotent receipt, content and quota cleanup, and SHA-256 equality at 1 KiB, 1 MiB, and 25 MiB in both directions |
| `npm run test:e2e` | Playwright Chrome for Testing | 1 test passed covering bootstrap and the QR link, two-device approval, an unpacked extension, file bytes in both directions, actual Chrome download completion, explicit PWA save confirmation, Arabic RTL, an offline shell with zero cached API responses, opted-in automatic download, and alarm and download record recovery after a browser restart |
| `npm audit --omit=dev` | npm registry audit | Reported zero production dependency vulnerabilities |

The installed Chromium 156 distro build did not load the unpacked extension from its command-line flags. The browser test uses the bundled Chrome for Testing 145, which loaded it successfully.

The persistent local runtime also returned successful responses for the health endpoint and the PWA shell. A separate visual inspection found no horizontal overflow on the 320 px Arabic enrollment screen.

The first GitHub Actions run reached browser installation after passing the other checks. Playwright 1.58.2 rejected the Ubuntu 26.04 runner image. CI now pins Ubuntu 24.04, which the installed Playwright version supports.

## Manual checks still unverified

- Install and run on physical iOS Safari and Android Chrome devices. Exercise native photo selection, QR scanning, saving to the Files/downloads interface, Arabic and English keyboard navigation, and offline recovery. Verify with VoiceOver and TalkBack.
- Measure notification latency on a desktop while switching profiles, suspending the machine, closing Chrome, and reopening it. Check notification opt-in, restricted download destinations, browser security prompts, and an interrupted download followed by manual retry.
- Verify staging over HTTPS using the configured Cloudflare account, exact extension allowlist, private bucket settings, production request ceilings, scheduled cleanup delays, deletion retries under service faults, and billing telemetry.
- Local tests used synthetic fixtures. No Cloudflare resource provisioning, deployment, billing activation, or extension publishing was performed.
