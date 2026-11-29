# NexDrop | جسر الملفات بين أجهزتك

NexDrop is a private, temporary file relay for one owner and up to five paired devices. An installable phone web app and a Chrome extension send original files, text, and links in both directions over the internet. A recipient can be offline when a transfer is sent. The interfaces support English and Arabic.

## Run locally

Use Node.js 24 and npm. The local runtime uses workerd through Miniflare, with local D1 and R2 bindings and no Cloudflare account.

```sh
npm ci
npm run dev
```

Open `http://localhost:8787`, choose **Set up the owner device**, and enter the setup secret from `.local/bootstrap-secret`. The file is generated with restricted permissions on first run. Local D1 and R2 data live under `.local/` and survive restarts.

### Pair Chrome

1. Run `npm run build:extension`.
2. Visit `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `apps/extension/dist`.
3. Copy the extension ID. Restart the local server with the exact extension origin enabled.

   ```sh
   NEXDROP_EXTENSION_ORIGINS=chrome-extension://YOUR_EXTENSION_ID npm run dev
   ```

4. On the web app, go to **Settings**, create a pairing link, and copy the link or code. Open NexDrop’s extension options and paste it. Compare the six-digit code shown on both devices, approve it on the creator, and finish pairing on Chrome.
5. Choose the recipient and send a test file. On Chrome, a download counts as received after Chrome confirms completion. On the phone, use **Confirm I saved it** after saving. Text is copied as plain text.

To use a different local port, set `NEXDROP_LOCAL_PORT` for the emulator and build the extension with the corresponding `NEXDROP_ORIGIN`. Unpacked extension IDs can change when the unpacked path or build key changes. Check the ID before updating the allowlist.

### Install on a phone

Use the HTTPS address of an authorized deployment. On iOS, open the address in Safari and use **Share → Add to Home Screen**. On Android, open it in Chrome and use **Install app** or **Add to Home screen**. Scan a pairing QR code with the phone’s camera to open the link, or paste the link or code on the pairing form. Use the native file picker to send photos or files.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:integration
npx playwright install chromium
npm run test:e2e
```

The build produces the local PWA in `apps/web/dist`, the Manifest V3 extension in `apps/extension/dist`, and the deployable Cloudflare build in `apps/web/.cloudflare/output/v1`. The end-to-end suite uses loopback port 8787 and Playwright’s bundled Chromium. Stop the local dev server before running it.

## Transfer and privacy policy

- Defaults are 25 MiB per file, 10 files per batch, 16 KiB per text item, 1 GiB of relay data, five active devices, and 24-hour retention. Files must contain at least one byte.
- The Worker uses HTTPS and private R2. Cloudflare and the server operator can access content. End-to-end encryption is a separate milestone.
- Files are available until expiration, cancellation, or confirmed receipt when the sender enables automatic deletion. Scheduled cleanup retries physical deletion. Chrome’s background checks depend on the browser running. The PWA checks while visible and keeps only its static shell for offline use.
- Account setup, deployment, pricing, and recovery procedures are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). See [docs/PROGRESS.md](docs/PROGRESS.md) for verified results and outstanding manual checks.
