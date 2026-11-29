# Planned monorepo

The ZIP contains directory scaffolding and specifications. Codex creates real source, package manifests, build and deployment files at implementation time. Proposed names can change with a documented reason.

```text
nexdrop-codex/
├── README.md
├── PROJECT.md
├── AGENTS.md
├── CODEX_PROMPT.md
├── STRUCTURE.md
├── .agents/skills/nexdrop-builder/SKILL.md
├── apps/
│   ├── web/                      # PWA: React + Vite
│   │   ├── src/{components,features,lib,i18n}/
│   │   └── public/               # manifest, icons, service worker assets
│   ├── extension/                # Chrome MV3, React popup
│   │   ├── src/{background,popup,options,lib}/
│   │   └── public/               # manifest + bundled icons
│   └── api/                      # Cloudflare Worker
│       ├── src/{routes,auth,storage,services,jobs}/
│       └── migrations/           # D1 SQL
├── packages/
│   ├── shared/src/               # schemas, DTOs, constants, pure state logic
│   └── api-client/src/           # typed client + platform adapters
├── tests/{unit,integration,e2e,fixtures}/
├── scripts/                      # local setup and release helpers
├── .github/workflows/            # CI, no automatic production deploy
└── docs/                         # specs, decisions, progress, release notes
```

Build web assets into the Worker static-assets deployment. Keep extension bundles independent. Choose appropriate npm scripts and Cloudflare configuration using verified current tooling; do not add both CLI configuration formats. Commit dependency lockfile after actual installation.
