<div align="center">

# ⚡ FlagLens

**The Developer Control Plane for Self-Hosted Flagsmith**

*Zero-friction onboarding · In-editor CodeLens, Hover & AST Cleanup · Interactive Terminal TUI · Safe Env Promotion & Rollback · Fail-Soft Edge Cache Proxy*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Flagsmith](https://img.shields.io/badge/Self--Hosted-Flagsmith_v2.295-6633FF?style=for-the-badge)](https://github.com/Flagsmith/flagsmith)
[![VS Code](https://img.shields.io/badge/VS_Code-Extension_v0.1.0-007ACC?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://github.com/martand-codes/FlagLens/releases/tag/v0.1.0)
[![Tests](https://img.shields.io/badge/Tests-10%2F10_Passing-10B981?style=for-the-badge)](#verification--tests)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge)](LICENSE)

🎬 **Demo Video (2:44):** https://youtu.be/mu6BkpVsbrI

<p align="center">
  <a href="#the-problem">The Problem</a> •
  <a href="#walkthrough">Story Walkthrough</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#benchmarks">Edge Proxy Benchmarks</a> •
  <a href="#quickstart">1-Click Judge Setup</a> •
  <a href="#scorecard">Track 03 Scorecard</a>
</p>

Built for **ToggleWars — Track 03: Build on Open Source Flagsmith**

<br />

<img src="assets/VS_Code_Sidebar.png" alt="FlagLens VS Code Control Center and Sidebar" width="98%" />
<p><em>FlagLens Control Center & Activity Bar inside VS Code: manage Development vs. Production flags, edit JSON/string values, detect drift, and promote safely without leaving your editor.</em></p>

</div>

---

<a id="the-problem"></a>
## 1. The Problem We Lived

Self-hosting **Flagsmith** takes one `docker compose up -d`. Actually building with it every day exposes **four real developer frictions**:

1. **Setup & Key Confusion:** New self-hosters hit two separate keys (read-only **Environment SDK Key** vs. admin **Personal API Key**) across multiple menus before writing a single `if` statement.
2. **Context-Switching Tax:** Every time you read `if (flags.isFeatureEnabled("..."))`, you alt-tab to `localhost:8000` just to check whether it's ON in `Development` or `Production`.
3. **Silent Flag Typos & Dead Code Debt:** Misspelling `hasFeature("hero_baner")` silently evaluates to `false` in production, and retired flags leave `if/else` dead branches behind.
4. **Risky Manual Promotions & DB Load:** Manually copying toggles from `Development` to `Production` causes drift and outages without snapshots, while high-frequency `/api/v1/flags/` reads hit Django + PostgreSQL directly.

**FlagLens** turns self-hosted Flagsmith into a unified **IDE + Terminal Control Plane** powered by one shared `.flaglens.json` config.

---

<a id="walkthrough"></a>
## 2. How FlagLens Works (Step-by-Step Walkthrough)

### Step A — 60-Second Onboarding & Diagnostics (`flaglens up` / `init` / `doctor`)
Instead of hunting through Flagsmith menus:
* **`flaglens up`** boots self-hosted Flagsmith via Docker Compose and waits for `/health`.
* **`flaglens init`** validates your Personal API Key, auto-discovers your Organisation, Project, and `Development` / `Production` SDK keys, and saves `.flaglens.json`.
* **`flaglens doctor`** verifies Node.js, Flagsmith reachability, API tokens, SDK keys, and Edge Proxy health in 1 second.

### Step B — Live Flag Intelligence Inside VS Code
Open any TypeScript, JavaScript, or Python file and FlagLens brings live Flagsmith state straight to the line of code:
* **Inline CodeLens:** Shows `Development` & `Production` values, `⚠ DRIFT` alerts, and 1-click `[Toggle]` / `[Edit Value]` directly above every flag call.
* **Rich Hover Cards:** Hover any flag string for an environment comparison table with clickable actions.
* **Missing-Flag Diagnostics + `Ctrl+.` Create:** Unknown flag names get underlined immediately—press `Ctrl+.` to create them inside self-hosted Flagsmith in 1 click.
* **TypeScript Compiler AST Cleanup (`Ctrl+.` & `flaglens clean`):** When a flag is ready to retire, unwrap `if/else` blocks (keeping either the ON or OFF branch) using the real TypeScript Compiler AST.

<div align="center">
  <img src="assets/Server.mjs.png" alt="FlagLens Inline CodeLens and Diagnostics" width="95%" />
  <p><em>Inline CodeLens & Sidebar above live flag calls in <code>examples/demo-app/server.mjs</code>.</em></p>
</div>

### Step C — Keyboard-First Terminal Dashboard (`flaglens tui`)
Prefer the terminal over the mouse? **`flaglens tui`** launches an interactive React-for-CLI (`ink`) control plane comparing `Development` vs. `Production` side-by-side:
* `↑/↓` select flag · `←/→` switch environment · **`Space`** toggle ON/OFF · **`E`** edit string/JSON values inline · **`D`** filter drifted flags only.

<div align="center">
  <img src="assets/FlagLens_TUI.png" alt="FlagLens Interactive Terminal UI" width="95%" />
  <p><em>Interactive Terminal Matrix (<code>flaglens tui</code>) showing live Development vs. Production state and drift detection.</em></p>
</div>

### Step D — Type Safety, Safe Promotion & Snapshot Rollback
* **`flaglens types`:** Generates `flaglens.generated.ts` (`FlagName` union + inferred `FlagValueMap`) so flag typos become **compile-time TypeScript errors**.
* **`flaglens scan [--strict] [--json]`:** Audits repos in CI/CD pipelines (includes ready-to-use [flaglens-ci.yml](.github/workflows/flaglens-ci.yml)).
* **`flaglens promote` & `flaglens rollback`:** Displays a Git-style `Dev → Prod` diff, **automatically saves a timestamped snapshot** in `.flaglens/snapshots/`, promotes selected flags, and restores Production in 1 command if anything breaks.
* **`flaglens watch`:** Streams live flag toggles and JSON edits across all environments in real time.

<div align="center">
  <img src="assets/FlagLens_Commands.png" alt="FlagLens Promote, Rollback, and Watch" width="95%" />
  <p><em>Safe Promotion with automatic backup snapshot, 1-command Rollback, and real-time <code>flaglens watch</code> stream.</em></p>
</div>

### Step E — Live Showcase App (`examples/demo-app`)
To prove everything end-to-end without leaving the repo, **Acme Cloud** (`examples/demo-app`) connects via the official `flagsmith-nodejs` SDK and reacts live to 4 real flag types:
* **String Remote Config** (`hero_banner`)
* **JSON Remote Config** (`pricing_config` → live price & discount calculation)
* **Boolean Feature Gate** (`ai_copilot_beta` → unlocks `AI_COPILOT.EXE`)
* **Global Kill-Switch** (`maintenance_mode` → instant maintenance lockdown)

<div align="center">
  <img src="assets/UI_Card.png" alt="Acme Cloud Showcase UI" width="95%" />
  <p><em>Acme Cloud Showcase reacting live with zero page-reload flicker, evaluation latency HUD, and telemetry stream.</em></p>
</div>

---

<a id="architecture"></a>
## 3. Architecture & Flows

### System Overview
```mermaid
flowchart LR
    Code["Your App / Demo App"] -->|"SDK Reads (<1ms Cache HIT)"| Proxy["FlagLens Edge Proxy (:8085)"]
    Proxy -->|"Cache MISS / Singleflight"| FS["Self-Hosted Flagsmith (:8000)"]
    Proxy -.->|"Flagsmith Down -> STALE-FALLBACK"| Code

    Dev["Developer"] -->|"CLI / Ink TUI / Watch / Promote"| CLI["flaglens CLI"]
    Dev -->|"CodeLens / Hover / Ctrl+. / Control Center"| VSC["FlagLens VS Code Extension"]

    CLI --> Core["@flaglens/core (API + Scanner + Codegen + Snapshots + AST Cleaner)"]
    VSC --> Core
    Core -->|"REST API + Auto-Invalidate"| FS
```

### End-to-End Flag Lifecycle
```mermaid
flowchart TD
    A["1. flaglens up / init"] --> B["Auto-discovers Org, Project & Env Keys -> .flaglens.json"]
    B --> C["2. Develop in VS Code"]
    C -->|"Missing flag"| D["Yellow Squiggle -> Ctrl+. Create in Flagsmith"]
    C -->|"Active flag"| E["CodeLens + Hover Card + Control Center + TUI"]
    E -->|"Type safety"| F["3. flaglens types -> flaglens.generated.ts"]
    E -->|"Release"| G["4. flaglens promote (saves Snapshot) -> rollback ready"]
    G -->|"Retire flag"| H["5. flaglens clean / Ctrl+. AST Branch Unwrap"]
```

### Fail-Soft Edge Cache Proxy Sequence
```mermaid
sequenceDiagram
    participant App as App / Demo App
    participant Proxy as FlagLens Proxy (:8085)
    participant FS as Self-Hosted Flagsmith (:8000)

    App->>Proxy: GET /api/v1/flags/
    alt Cache HIT (within TTL)
        Proxy-->>App: 200 OK (X-FlagLens-Cache: HIT)
    else Cache MISS (Singleflight Coalesced)
        Proxy->>FS: Forward GET /api/v1/flags/ (6s timeout)
        alt Flagsmith Healthy
            FS-->>Proxy: 200 OK JSON
            Proxy-->>App: 200 OK (X-FlagLens-Cache: MISS)
        else Flagsmith Down / Timeout
            Proxy-->>App: 200 OK (X-FlagLens-Cache: STALE-FALLBACK)
        end
    end
```

---

<a id="benchmarks"></a>
## 4. Edge Cache Proxy & Latency Benchmark

`flaglens proxy` runs a lightweight, singleflight-coalesced HTTP cache on port `8085` (`compose.demo.yaml` included) with automatic invalidation on every CLI/VS Code toggle plus `POST /_flaglens/webhook` support.

Measured locally against self-hosted Flagsmith (`30` requests, `Development` environment via `flaglens bench -n 30`):

| Target | Avg Latency | P50 | P95 | Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Direct Flagsmith (`:8000`)** | `26.71 ms` | `28.69 ms` | `33.75 ms` | Hits Django + PostgreSQL per request |
| **FlagLens Edge Proxy (`:8085`)** | **`12.22 ms`** | **`15.19 ms`** | **`16.53 ms`** | **2.2x faster**, zero DB hits, `STALE-FALLBACK` resilience |

---

<a id="quickstart"></a>
## 5. One-Click & 60-Second Judge Setup Guide

### Option A: One-Click VS Code Extension Install (No Build Required)
1. Download **`flaglens-vscode-0.1.0.vsix`** from **[GitHub Releases (v0.1.0)](https://github.com/martand-codes/FlagLens/releases/tag/v0.1.0)**.
2. Install in one command:
   ```bash
   code --install-extension flaglens-vscode-0.1.0.vsix
   ```

### Option B: Full Local Stack (60 Seconds from Clone)

#### 1. Start Self-Hosted Flagsmith
```bash
git clone https://github.com/martand-codes/FlagLens.git
cd FlagLens
docker compose up -d
```
Open **[http://localhost:8000](http://localhost:8000)**, create your admin account, organisation, and project, then copy your **Personal API Key** (**Account → API Keys**).

#### 2. Install, Build & Link `flaglens` CLI
```bash
npm install
npm run build
npm test
npm link --workspace=packages/cli
```

#### 3. Connect, Auto-Seed & Launch the Live Showcase
```bash
cd examples/demo-app
flaglens init      # Paste your Personal API Key (writes .flaglens.json)
npm run seed       # Auto-creates all 4 demo flags in Flagsmith
flaglens doctor    # Verifies Flagsmith, token, and SDK keys
npm start          # Starts Acme Cloud at http://localhost:4000
```
Open `examples/demo-app` in VS Code (`code .`), click the **🚀 FlagLens** icon in the Activity Bar, and test **Control Center**, **Inline CodeLens**, **Hover Cards**, and **`flaglens tui`**!

*(Optional: run `flaglens proxy` in a second terminal and `$env:USE_EDGE_PROXY="1"; npm start` to run the showcase through the Edge Cache Proxy.)*

---

<a id="verification--tests"></a>
## 6. Verification & Automated Tests (`10/10` Passing)

```bash
npm test
```
* **`@flaglens/core` (`7/7` passing):** Flag scanner (`hasFeature`/`getValue`), TypeScript codegen, promotion diffing, Edge Proxy HIT/MISS/invalidation, TypeScript AST cleanup (normal & negated `if`), and `.flaglens.json` / snapshot persistence.
* **`flaglens` CLI (`3/3` passing):** Full 13-command surface (`up`, `init`, `tui`, `scan`, `types`, `promote`, `rollback`, `watch`, `toggle`, `proxy`, `bench`, `clean`, `doctor`), `--version`, and strict `--json` error codes.
* **`flaglens-vscode`:** `tsc --noEmit` (`0` errors) and `vsce package` (`0` warnings).

---

<a id="how-we-used-flagsmith"></a>
## How We Used Open-Source Flagsmith

Flagsmith is the core source of truth behind every feature in **FlagLens**:

1. **Self-Hosted Docker Stack (`docker-compose.yml`):** Runs Flagsmith (`v2.295`) + PostgreSQL locally on port `8000` (`flaglens up` bootstraps and checks `/health` automatically).
2. **Flagsmith Management REST API (`/api/v1/...`):** `@flaglens/core` authenticates via your Personal API Token (`Authorization: Token <key>`) to:
   * Auto-discover Organisations, Projects, and Environment SDK Keys (`/api/v1/organisations/`, `/api/v1/projects/`, `/api/v1/environments/?project=<id>`).
   * Compare & manage feature states across `Development` and `Production` (`/api/v1/projects/<id>/features/`, `PATCH /api/v1/environments/<key>/featurestates/<id>/`).
   * Create missing flags directly from VS Code (`POST /api/v1/projects/<id>/features/`).
3. **Official Flagsmith Node.js SDK (`flagsmith-nodejs`):** Powers the **Acme Cloud** showcase (`examples/demo-app/server.mjs`) evaluating String, JSON, Feature Gate, and Kill-Switch flags in real time.
4. **Edge Cache Proxy & Webhooks:** Caches `/api/v1/flags/` & `/api/v1/identities/` responses by `X-Environment-Key` with `STALE-FALLBACK` resilience and instant webhook invalidation (`POST /_flaglens/webhook`).

---

<a id="scorecard"></a>
## 7. Track 03 Scorecard Alignment

| Track 03 Criterion | How FlagLens Delivers |
| :--- | :--- |
| **Self-Hosted Flagsmith** | Built around Dockerized Flagsmith (`docker-compose.yml`, `compose.demo.yaml`, `flaglens up` / `init` / `doctor`). |
| **Integrations & Plugins** | Prebuilt VS Code Extension (`.vsix`), Ink Terminal UI, GitHub Action CI (`flaglens-ci.yml`), and Edge Proxy. |
| **Developer Tools** | CodeLens, Hover Cards, `Ctrl+.` Flag Creation & AST Cleanup, Control Center, TypeScript Codegen, Safe Promote/Rollback, Live Watch. |
| **Easy for Others to Reuse** | Zero-build `.vsix` on GitHub Releases, `npm link` global CLI, `npm run seed` idempotent seeder, and 60-second setup guide. |

---

## Author
Built by **Martand Prakhar** ([@martand-codes](https://github.com/martand-codes)) · Licensed under [MIT](LICENSE).
