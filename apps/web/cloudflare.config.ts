import { bindings, defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'nexdrop',
    entrypoint: '../api/src/index.ts',
    compatibilityDate: '2026-11-29',
    assets: { runWorkerFirst: true },
    observability: { enabled: true, logs: { invocationLogs: false }, traces: { enabled: false } },
    env: {
      ASSETS: bindings.assets(),
      API_GATE: bindings.rateLimit({ namespace: '530941029', simple: { limit: 240, period: 60 } }),
      DB: bindings.d1({ id: process.env.NEXDROP_D1_ID ?? '00000000-0000-4000-8000-000000000000', name: 'nexdrop' }),
      FILES: bindings.r2({ name: process.env.NEXDROP_R2_BUCKET ?? 'nexdrop-private' }),
      APP_ENV: bindings.text('production'),
      APP_ORIGIN: bindings.text(process.env.NEXDROP_ORIGIN ?? 'https://nexdrop.invalid'),
      EXTENSION_ORIGINS: bindings.text(process.env.NEXDROP_EXTENSION_ORIGINS ?? ''),
      MAX_FILE_BYTES: bindings.text(process.env.NEXDROP_MAX_FILE_BYTES ?? ''),
      MAX_OWNER_BYTES: bindings.text(process.env.NEXDROP_MAX_OWNER_BYTES ?? ''),
      RETENTION_HOURS: bindings.text(process.env.NEXDROP_RETENTION_HOURS ?? ''),
    },
    triggers: [triggers.scheduled({ schedule: '*/5 * * * *' })],
  },
})
