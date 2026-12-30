<div align="center">

<br />

<img src="packages/console/public/favicon.svg" width="96" height="96" alt="Orky logo: an O shaped like an orca's head, with a dorsal fin on top and the white eye patch inside" />

# Orky

**The command post for your coding agents.**

[![MIT License](https://img.shields.io/badge/license-MIT-0a84ff?style=for-the-badge)](LICENSE)
[![npm](https://img.shields.io/npm/v/orky-cw?style=for-the-badge&color=bf5af2)](https://www.npmjs.com/package/orky-cw)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.13-30d158?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/typescript-strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://typescriptlang.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-ff9f0a?style=for-the-badge)](CONTRIBUTING.md)

<br />

**Orky** (formerly Forge) is a visual dashboard for your coding agents. Start a task from a pull request or a ticket, watch each agent's terminal, see which one needs you and what it costs, on Claude Code, Codex, Pi or OpenCode.

```bash
npx orky-cw
```

or [**download the Mac app**](https://github.com/avarajar/orky/releases/latest/download/Orky-mac-arm64.dmg) (Apple silicon)

[Website](https://avarajar.github.io/orky/) &bull; [Getting Started](#getting-started) &bull; [Screenshots](#screenshots) &bull; [Architecture](#architecture) &bull; [Modules](#modules) &bull; [Roadmap](#roadmap)

<br />

---

</div>

<br />

## What It Does

Every task runs in its own git worktree, on the account and harness you pick. From one web dashboard you get:

- **What waits on you** — Home puts the most urgent session that needs you in front, permissions first, with the exact command or question; answer it there with 1, 2 or 3 and the next one takes its place
- **Know which agent needs you** — each live session reads as working, asking permission, asking a question, ready for you or stopped on an error; the page title counts them and a browser notification can tell you (Claude Code has its own rules; other harnesses report activity)
- **Start from anything** — paste a pull request, a Linear or Notion link, or say what you need; Orky picks the project and the kind of session, and you can change the agent, model, base branch and MCPs before it starts
- **A page for each project** — its goal, brief, decisions and material next to its sessions, pull requests, account, base branch and start instructions
- **The session** — read the conversation and reply, answer permissions and menus, or open the agent's own screen; beside it are the changes against the base branch, the pull requests with checks, review and merge, a plain terminal in the same folder, the context, tokens and cost, the MCPs, the plugins and the subagents at work
- **Updates from your sources** — new comments and edits on the Linear issue, the Notion page or the pull request arrive in the session they belong to, and can be sent to its agent
- **All sessions** — search and filter by state, project, account, kind and agent
- **Move fast** — ⌘K searches everything, ⌘← and ⌘→ go through the sessions on the bar, Space goes to the next one that waits, and holding ⌥ shows every key
- **Usage limits** — each account's 5-hour and weekly windows for Claude Code and Codex, with when they reset and whether you are ahead of pace
- **Any harness** — run a session on Claude Code, Codex, Pi or OpenCode (needs CW 0.3.0)
- **Safe close** — Mark as done asks first when there are uncommitted changes, unpushed commits or an open pull request
- **From your phone** — pair it once and answer, reply, dictate or start a session over your own Tailscale network
- **Accounts** — each harness's status per account and one-click Connect; Codex logs in with a device code, no terminal
- **Skills and plugins** — browse and edit global, account and project skills, install from skills.sh, update a plugin per account, and propose a new skill to a plugin's repository as a pull request
- **Prototypes** — launches [Liveframe](https://liveframe.monokulabs.com): create or pull a frame, open an agent in it, push a version
- **Memory and Infra** — the Kioku brains each project reads, and the Docker stacks your sessions left running
- **Night and Day** — a quiet, neutral look where colour means something, reduced-motion aware, down to phone width

### Under the hood

Orky runs on [CW (Coding Workspace)](https://github.com/avarajar/cw), an open-source command line tool that creates a git worktree per task and starts the agent on the right account and harness. The npm package and the Mac app install it for you, and you can also use it from a terminal (`~/.cw/bin/cw`). Orky reads `~/.cw/` (sessions, projects, accounts, skills) and `~/.claude/` (MCPs, plugins, settings).

<br />

## Screenshots

> **[See it moving on the website →](https://avarajar.github.io/orky/)** The pictures here and the recordings there are the real console over invented data; `site/capture` takes them.

### Home
The most urgent session that needs you is in front, with exactly what it asks. Answer it and the next one takes its place.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png" /><img src="docs/screenshots/home-light.png" alt="Home, with a permission request in front and five sessions behind it" /></picture>

<table>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/start-dark.png" /><img src="docs/screenshots/start-light.png" alt="The start box with a Linear link, its kind, agent, model, branch and MCPs" /></picture><br /><sub><b>Start from anything</b>: a link or your own words, on the right project</sub></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/search-dark.png" /><img src="docs/screenshots/search-light.png" alt="Search over a session, listing sessions, projects and pages" /></picture><br /><sub><b>⌘K</b>: sessions, projects, pages and commands</sub></td>
  </tr>
</table>

### A session
The conversation, and everything around it: context, tokens and cost, the subagents at work, MCPs, plugins and memory.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/session-dark.png" /><img src="docs/screenshots/session-light.png" alt="A session with its conversation and, beside it, two subagents working" /></picture>

<table>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/changes-dark.png" /><img src="docs/screenshots/changes-light.png" alt="The changes of a session against its base branch, and its pull request" /></picture><br /><sub><b>Changes</b>: files, commits and the pull request with its checks and review</sub></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/project-dark.png" /><img src="docs/screenshots/project-light.png" alt="A project page with its goal, brief, decisions, sessions and pull requests" /></picture><br /><sub><b>Project</b>: the goal, the brief and the decisions next to the work</sub></td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/accounts-dark.png" /><img src="docs/screenshots/accounts-light.png" alt="Accounts with every harness and its usage limits" /></picture><br /><sub><b>Accounts</b>: every harness and how much of each limit is left</sub></td>
    <td width="50%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/phone-dark.png" /><img src="docs/screenshots/phone-light.png" alt="The phone, with what waits on you" width="240" /></picture><br /><sub><b>Phone</b>: answer from anywhere, over your own network</sub></td>
  </tr>
</table>

<br />

## Getting Started

### Mac app

1. **[Download Orky-mac-arm64.dmg](https://github.com/avarajar/orky/releases/latest/download/Orky-mac-arm64.dmg)**, for Macs with Apple silicon. Older versions are in [Releases](https://github.com/avarajar/orky/releases).
2. Open it and drag Orky to Applications.
3. Open Orky. Apple has not notarized it, so macOS blocks it the first time: open System Settings, then Privacy & Security, and choose **Open Anyway**. Or run `xattr -dr com.apple.quarantine /Applications/Orky.app` once.

It needs no Node.js. The menu bar shows how many sessions wait on you; closing the window keeps them running, and Quit stops them. The app does not update itself: download it again for a new version.

### Terminal

```bash
npx orky-cw               # or: npm install -g orky-cw && orky
```

It opens `http://localhost:3000` (`--port` and `--no-open` change that).

### First steps

1. **Connect an account** — open Pages, then Accounts, add one and connect Claude Code, Codex, Pi or OpenCode. Codex logs in with a device code, no terminal.
2. **Add a project** — press + beside Projects to add a folder or start one from an idea.
3. **Start a session** — press N and paste a pull request, a Linear or Notion link, or say what you need.

### Prerequisites

Orky runs on macOS and Linux. On Windows, run it inside WSL.

| Requirement | Version | Install |
|-------------|---------|---------|
| **Node.js** | >= 22.13 | [nodejs.org](https://nodejs.org). Not for the Mac app |
| **Bash** | >= 4 | macOS ships 3.2: `brew install bash` |
| **Python 3** | >= 3.9 | Used for session management |
| **Git** | any recent | Worktree support required |
| **A harness** | latest | At least one of Claude Code (`npm i -g @anthropic-ai/claude-code`), Codex, Pi or OpenCode |
| **[CW](https://github.com/avarajar/cw)** | >= 0.3.0 | Installed by the npm package and the Mac app. From source: `git clone https://github.com/avarajar/cw.git && cd cw && ./install.sh` |
| **pnpm** | >= 11 | Only to run Orky from source: `corepack enable && corepack prepare pnpm@latest --activate` |

### How Orky installs CW

The npm package and the Mac app carry CW, so you don't install it separately. With CW on your PATH, `cw forge` starts Orky too. Each time Orky starts it checks `~/.cw`:

- No CW: it installs the one it carries.
- A CW it installed: it updates it when this Orky carries a newer one, so updating Orky updates CW.
- A CW you installed yourself: it leaves it alone unless the one it carries has a higher version. A `cw` elsewhere on your PATH is always left alone.

It never edits `.zshrc` or `.bashrc`. Orky's sessions find `cw` on their own; to run `cw` in a terminal, add `~/.cw/bin` to your PATH. `FORGE_SKIP_CW_INSTALL=1` turns all of this off.

The only native module is `node-pty`, for the terminals. It ships ready to use for macOS and for Linux with glibc (Debian, Ubuntu, Fedora…) on x64 and arm64, so the package installs even where npm skips install scripts, as npm 12 does by default. On Alpine and other musl systems it has to compile: that needs Python 3, `make`, a C++ compiler and, on npm 12, approving `node-pty`'s install script (see `npm help approve-scripts`).

### From source

```bash
git clone https://github.com/avarajar/orky.git
cd orky
pnpm start
```

That's it — installs dependencies, builds, and opens the dashboard at `http://localhost:3000`. The first run takes ~1–2 minutes while it installs 249 packages and compiles the monorepo; subsequent starts are near-instant thanks to Turborepo's cache. A checkout does not install CW: install it from its repository.

### Remote access

Orky listens on `127.0.0.1` and only answers requests from your own machine, because its API starts agents, logs accounts in, imports API keys and can delete project files. A page on another site can't call it, and neither can another computer on your network.

To reach it from another computer, set `FORGE_HOST` and a token (for example `FORGE_HOST=0.0.0.0 FORGE_AUTH_TOKEN=$(openssl rand -hex 24) forge`). Orky refuses to start without one. That turns the same-machine check off, so the token is what protects the API and the terminals: open `http://<host>:3000/auth?token=<token>` once in each browser, and scripts send `Authorization: Bearer <token>`. Prefer a private network such as Tailscale over an open one. From a remote browser, only Codex's device code can connect an account; the other harnesses' browser logins redirect to `localhost` on the machine running Orky.

### Development

To work on Orky itself:

```bash
pnpm install
pnpm dev
```

<br />

## Architecture

```
┌─────────────────────────────────────────────────────┐
│              FORGE CONSOLE (Preact + UnoCSS)         │
│    ~130KB gzipped with xterm.js · dark/light themes  │
└───────────────────────┬──────────────────────────────┘
                        │ HTTP + WebSocket
┌───────────────────────┼──────────────────────────────┐
│              FORGE SERVER (Hono)                       │
│                                                       │
│   Origin guard (same machine) · bearer auth (team)    │
│                                                       │
│   CW Reader    PTY Manager    Login Manager           │
│   (sessions,   (node-pty,     (device code,           │
│    projects,    xterm.js)      API key import)        │
│    MCPs)                                              │
│                                                       │
│   Skills       Liveframe      Module Loader           │
│   (skills.sh)  (lf CLI)       (forge-module.json)     │
│                                                       │
│   SQLite (local) ──── or ──── PostgreSQL (team)       │
└───────────────────────┬───────────────────────────────┘
                        │
          ┌─────────────┼─────────────┐
          │             │             │
     ~/.cw/        ~/.claude/     Harness: Claude Code,
     sessions      settings       Codex, Pi, OpenCode
     projects      plugins        (spawned via cw work,
     accounts      MCPs           review, launch)
```

### Tech Stack

| Layer | Tech |
|-------|------|
| Server | Hono (Node.js) |
| Dashboard | Preact + UnoCSS + Vite |
| Terminal | xterm.js + node-pty (WebSocket) |
| Database | node:sqlite (local) / PostgreSQL (team) |
| CLI | Commander.js |
| Build | Turborepo |
| Tests | Vitest (349 tests in `packages/core`) |
| Language | TypeScript (strict) |

### Monorepo Structure

```
packages/
  core/       → Hono server, CW reader, PTY manager, harness logins, skills, Liveframe, DB
  console/    → Preact dashboard (app, pages, components, hooks, design tokens)
  ui/         → Shared components (Terminal, StatusCard, ActionButton, Toast...)
  sdk/        → Module SDK v1 (definePanel, defineModule, defineAction, defineRoute, defineJob, onEvent, types)
  cli/        → CLI commands (orky init/console/doctor/module/project/run)
  platform/   → Entry point and the published package (`orky-cw` on npm, also published as `forge-cw`), with CW bundled
modules/
  mod-hello/      — Minimal example manifest
  mod-dev/        — CW wrapper (worktrees, sessions)
  mod-scaffold/   — Project creation wizard
  mod-planning/   — Linear + Notion + diagrams
  mod-design/     — Figma + tokens + wireframes
  mod-qa/         — qa-pilot escalation inbox (PRs that need a human)
  mod-release/    — Deploy, flags, rollback, changelog
  mod-monitor/    — Health, errors, uptime, costs
```

<br />

## Console Architecture

The dashboard is a Preact SPA with this component structure:

```
App → one view per address
├── Sidebar → Home, All sessions, projects with their open sessions, limits, pages, theme
├── Home → what waits on you, news from your tickets, what runs, the start box
├── All sessions → search and filters
├── Project → goal, brief, decisions, material, sessions, pull requests, settings
├── Session → conversation and reply, or the agent's screen; updates, changes, terminal and details beside it
├── Pages → Accounts, Agents, Skills, Prototypes, QA, Memory, Infra, Phone and each module's
├── Dock → over the page: open sessions, then the ones that wait
└── Dialogs → search, limits, add project, project settings, mark as done
```

Design tokens (colours, shadows, motion) live in `styles/theme.css` for both themes. `node packages/console/scripts/demo/server.mjs` serves the built dashboard over invented data on port 4870.

### Keyboard

| Keys | Action |
|------|--------|
| `⌘K` or `/` | Search everything |
| `Space` | Next session that waits |
| `1` `2` `3` | Answer what is asked |
| `N` | New session |
| `P` | Add a project |
| `M` | Pages |
| `⌘←` `⌘→` | Previous or next session on the bar, with the caret in its reply |
| `⌘1`–`⌘9` | Go to an open session |
| `⌘W` | Close the session's tab |
| `⌘L` | Home |
| `⌘J` | Switch light and dark |
| Right `⌥` | Dictate where you are writing: hold it, or tap to start and stop |
| `V` or `⇧` right `⌥` | Start a session by voice |
| Hold `⌥` | Show each key where it works |

<br />

## Modules

A module adds a page to the sidebar and code to the server, and installs into a running Orky with no rebuild:

```bash
orky module install @yourorg/mod-yourname   # shows its permissions and asks first (or + next to Modules in the sidebar)
orky module create mod-yourname             # scaffold one
orky module dev ./mod-yourname              # load it, rebuild and reload on change
```

A module is an npm package with a `forge-module.json` that declares what it may touch (`network`, `fs:read`,
`fs:write`, `shell`, `pty`); Orky checks every call against those permissions. Its server half defines routes,
actions, jobs and event handlers with `@forge-dev/sdk`; its view is a Preact component that shares Orky's Preact and
`@forge-dev/ui` through an import map. Actions that reach a third party or spend money (`effect: "external"`) always go
through Orky's confirmation, enforced by the server. A broken module shows as disabled with its reason, and a view
that crashes stays in its own area.

Permissions are a contract, not a sandbox: module code runs in Orky's process, so install only modules you trust.

See [docs/module-authoring.md](docs/module-authoring.md) and [docs/sdk-reference.md](docs/sdk-reference.md). mod-qa
still uses the older manifest (shell `actions` with `params` passed as `FORGE_PARAM_<NAME>` environment variables) and
backs the QA view.

<br />

## Development

```bash
pnpm install          # Install all workspace deps
pnpm dev              # Dev mode (all packages)
pnpm build            # Build all
pnpm test             # Run all tests
```

`pnpm dev` runs the package watchers and the Vite dashboard on `http://localhost:5173`, but not the API server. Vite proxies `/api` and `/ws` to port 3000, so run `FORGE_NO_OPEN=1 node packages/platform/dist/index.js` in another terminal after `pnpm build`.

### Publishing

`packages/platform` is the only published package, as `orky-cw` (and, for older installs, still as `forge-cw`). `pnpm pack` in `packages/platform` runs `scripts/pack.mjs`, which builds the workspace, bundles the server into `dist/index.js` (the workspace packages inlined, npm dependencies left external), copies the console and mod-qa's manifest, and copies the CW commit pinned in `packages/platform/cw.lock.json` into `cw/`. The `Release` workflow publishes it: every push to `main` that changes the version in `packages/platform/package.json` runs the tests, packs and publishes through npm trusted publishing, and skips a version npm already has. `Bump CW` pins each new CW `main`, raises the patch version, merges once tests and the pack pass, and starts `Release`, so a CW change reaches `npx orky-cw` on its own. To release Orky changes, raise the version in a pull request.

The Bump CW workflow checks CW's `main` every day and opens a pull request that moves the pin. CW can also trigger it after a merge with `gh api repos/avarajar/orky/dispatches -f event_type=cw-updated`. To bundle something else locally, set `FORGE_CW_SOURCE` (a clone or URL) and `FORGE_CW_REF`.

### Run specific package

```bash
cd packages/core && pnpm vitest        # core tests
cd packages/console && pnpm vite       # Dashboard dev server
```

### Environment

| Variable | Default | Purpose |
|----------|---------|---------|
| `FORGE_PORT` | `3000` | Listen port |
| `FORGE_HOST` | `127.0.0.1` | Listen address; a non-loopback value turns off the same-machine check and requires `FORGE_AUTH_TOKEN` |
| `FORGE_DB_URL` | — | PostgreSQL URL for team mode |
| `FORGE_AUTH_TOKEN` | — | Required when Orky is reachable from other machines (`FORGE_HOST` or team mode), 16+ characters; browsers sign in at `/auth?token=…` |
| `FORGE_NO_OPEN` | — | `1` skips opening the browser |
| `FORGE_SKIP_CW_INSTALL` | — | `1` stops the npm package and the Mac app from installing or updating CW |

<br />

## Roadmap

| Phase | Status | What |
|-------|--------|------|
| **0: Foundation** | Done | Core server, dashboard shell, module system, CLI, UI kit |
| **1: CW Integration** | Done | CW reader, sessions, PTY terminals, multi-tab |
| **2: Full Ecosystem** | Done | Module manifests, team mode (PostgreSQL + auth) |
| **3: Polish** | In progress | UX improvements, error handling, performance |
| **Harness integration** | Done | Claude Code, Codex, Pi and OpenCode sessions, Accounts screen, same-machine API |
| **Distribution** | Done | `orky-cw` on npm with CW bundled, ready-made binaries for macOS and Linux |

<br />

## License

MIT &copy; [Jose Andrade](https://github.com/avarajar)
<div align="center">
<br />

---

<br />

**Built with Orky + [CW](https://github.com/avarajar/cw) + [Claude Code](https://claude.ai/code)**

<sub>Powered by [Hono](https://hono.dev), [Preact](https://preactjs.com), [xterm.js](https://xtermjs.org), and the open-source community.</sub>

</div>
