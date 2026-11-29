import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const manifestPublicKey = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA8g19CQKoV0ZANADmYf8xd885axxoQQ3qBsUB8fcmZkNLXPwnAoHU84lUYzRY8Jt7uyT8k6HtZn66zTOMo38Quqjxh1FQWYawKDlKkh1F9ZNE6bRnn+3z2bYleg5Vw+jDUa1wTbOqBDxQ6agaIUJ0WT0n+i9Sza59sYvEnwgTD7CmEuKlh9sHHFmYXwOLbtPvSiFYnP0T78WeBcr1NH//xSc/GZcXJHuxB2pbGCfG9t7dRSASVoU9M5Au2C0cv2SeFp+xcN+V9LEWbxoXSF0vAQqp57yvp3F0esDbr71KN6eFOxfWh2OEIQnBjfDVat0g/JcPjpG95U/7DkuZUE1wfwIDAQAB'

const root = fileURLToPath(new URL('.', import.meta.url))
const url = new URL(process.env.NEXDROP_ORIGIN || 'http://localhost:8787')
if (url.origin !== url.href.slice(0, -1) || !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
  throw new Error('NEXDROP_ORIGIN must be a single HTTPS origin or HTTP loopback origin')
}
const permission = url.protocol + '//' + url.hostname + '/*'

export default defineConfig({
  root,
  define: { __NEXDROP_ORIGIN__: JSON.stringify(url.origin) },
  build: {
    rollupOptions: {
      input: { popup: root + 'popup.html', options: root + 'options.html', background: root + 'src/background/index.ts' },
      output: { entryFileNames: '[name].js' },
    },
  },
  plugins: [{
    name: 'nexdrop-manifest',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify({
        manifest_version: 3,
        key: manifestPublicKey,
        name: 'NexDrop',
        version: '0.1.0',
        description: 'Transfer files and text between your paired devices.',
        minimum_chrome_version: '120',
        permissions: ['storage', 'alarms', 'downloads', 'notifications', 'clipboardWrite'],
        host_permissions: [permission],
        icons: { '192': 'icon-192.png' },
        action: { default_popup: 'popup.html', default_icon: 'icon-192.png' },
        options_ui: { page: 'options.html', open_in_tab: true },
        background: { service_worker: 'background.js', type: 'module' },
      }, null, 2) })
    },
  }],
})
