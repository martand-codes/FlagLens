<div align="center">

# ⚡ FlagLens

**The Developer Control Plane for Self-Hosted Flagsmith**

*VS Code Inline Extension · Interactive Terminal UI · TypeScript Codegen · Safe Env Promotion & Rollback · Fail-Soft Edge Cache Proxy*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Flagsmith](https://img.shields.io/badge/Self--Hosted-Flagsmith_v2.295-6633FF?style=for-the-badge)](https://github.com/Flagsmith/flagsmith)
[![VS Code](https://img.shields.io/badge/VS_Code-Extension-007ACC?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge)](LICENSE)

Built for **ToggleWars — Track 03: Build on Open Source Flagsmith**

</div>

---

## Why FlagLens?

Setting up and developing against **self-hosted Flagsmith** comes with four daily frictions:
1. **Onboarding & Key Confusion:** Environment SDK keys (read-only) vs. Personal API keys (admin/write) live in separate menus.
2. **Context-Switching Tax:** Constantly alt-tabbing to `localhost:8000` just to check, toggle, or edit a flag's value.
3. **Silent Flag Typos & Drift:** Misspelling `hasFeature("hero_baner")` silently evaluates to `false` in production, while `Development` vs. `Production` drift goes unnoticed.
4. **Upstream Load:** Repeatedly hitting self-hosted Flagsmith (`/api/v1/flags/`) hits Django + PostgreSQL on every request.

**FlagLens** eliminates all four from a single `.flaglens.json` config.

---

## Architecture

```mermaid
flowchart LR
    Code["Your App / Demo App"] -->|"SDK Reads (<1ms Cache HIT)"| Proxy["FlagLens Edge Proxy (:8085)"]
    Proxy -->|"Cache MISS / Refresh"| FS["Self-Hosted Flagsmith (:8000)"]
    Proxy -.->|"Flagsmith Down -> STALE-FALLBACK"| Code

    Dev["Developer"] -->|"CLI / Ink TUI / Watch / Promote"| CLI["flaglens CLI"]
    Dev -->|"CodeLens / Hover / Ctrl+. / Control Center"| VSC["FlagLens VS Code Extension"]

    CLI --> Core["@flaglens/core (API + Scanner + Codegen + Snapshots)"]
    VSC --> Core
    Core -->|"REST API + .flaglens.json"| FS
```

---

## Features

### 1. VS Code Extension (`packages/vscode` — Prebuilt `.vsix` Included)
* **Inline CodeLens:** Live `Development` & `Production` states, values, `⚠ DRIFT` badges, and 1-click `[Toggle]` / `[Edit Value]` directly above `hasFeature()` / `getValue()` calls.
* **Rich Hover Cards:** Hover any flag name for an environment comparison table with clickable `Toggle`, `Edit Value`, and `Open Flagsmith` links.
* **Missing-Flag Diagnostics + `Ctrl+.` Quick Fix:** Underlines unknown flag names in code and creates them in self-hosted Flagsmith in 1 click.
* **AST Flag Cleanup (`Ctrl+.` & `flaglens clean`):** Uses the TypeScript Compiler AST to remove stale `if/else` flag checks and keep the winning ON/OFF branch.
* **Control Center Webview (`FlagLens: Open Control Center`):** Full interactive dashboard tab inside VS Code with toggle pills, inline value editor, Promote button, and live Edge Proxy cache stats.
* **Sidebar Tree & Status Bar:** Activity Bar explorer + bottom-left live drift counter.

### 2. CLI & Interactive Terminal Control Plane (`packages/cli`)
* `flaglens up` — Boots self-hosted Flagsmith via Docker Compose, waits for health, and runs `init`.
* `flaglens init` — Auto-discovers Organisation, Project, and Environments; writes `.flaglens.json`.
* `flaglens tui` — Interactive `ink` matrix (`↑/↓` flag, `←/→` env, `Space` toggle, `E` edit value, `D` drift filter).
* `flaglens types` — Generates `flaglens.generated.ts` with `FlagName` union & inferred `FlagValueMap` for compile-time safety.
* `flaglens promote` / `flaglens rollback` — Git-style `Dev → Prod` diff, automatic `.flaglens/snapshots/` backup, and 1-command rollback.
* `flaglens scan [--strict] [--json]` — Finds missing/typo flags in code (includes `.github/workflows/flaglens-ci.yml`).
* `flaglens watch` — Real-time terminal audit stream of flag changes across all environments.
* `flaglens clean <flag> --keep on|off` — Removes stale flag branches via TypeScript AST (`--dry-run` supported).
* `flaglens proxy` / `flaglens bench` — Fail-soft edge cache proxy (`:8085`) with webhook auto-invalidation (`/_flaglens/webhook`) + latency benchmark.
* `flaglens doctor` — Self-diagnostic check for Node, Flagsmith health, API token, SDK keys, and Edge Proxy.

---

## Edge Cache Proxy Benchmark

Measured locally on Windows against self-hosted Flagsmith (`30` sequential requests, `Development` environment):

| Target | Avg Latency | P50 | P95 | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Direct Flagsmith (`:8000`)** | `26.71 ms` | `28.69 ms` | `33.75 ms` | Hits Django + PostgreSQL |
| **FlagLens Edge Proxy (`:8085`)** | **`12.22 ms`** | **`15.19 ms`** | **`16.53 ms`** | **2.2x faster**, zero DB hits, `STALE-FALLBACK` if Flagsmith restarts |

---

## 60-Second Judge Quickstart

### 1. Start Self-Hosted Flagsmith
```bash
docker compose up -d
```
Open `http://localhost:8000`, create your account, organisation, and project, then copy your Personal API Key (**Account → API Keys**).

### 2. Install, Build & Link `flaglens`
```bash
npm install
npm run build
npm test
npm link --workspace=packages/cli
```

### 3. Connect, Seed & Run the Live Showcase (`examples/demo-app`)
```bash
cd examples/demo-app
flaglens init
npm run seed
npm start
```
Open `http://localhost:4000` (Acme Cloud Showcase powered by `hero_banner`, `pricing_config`, `ai_copilot_beta`, and `maintenance_mode`).

### 4. Install the Prebuilt VS Code Extension
```bash
code --install-extension packages/vscode/flaglens-vscode-0.1.0.vsix
```
Open `examples/demo-app` in VS Code and open `server.mjs`!
