# Forge (Orky) — Visual Dashboard for CW

## What is this

Forge is the web dashboard for CW (Coding Workspace), shown to people as **Orky** (tab title, sidebar, favicon `packages/console/public/favicon.svg`, `components/OrkyMark.tsx`, `Orky.app`); the npm package is `orky-cw` (still also published as `forge-cw`) whose command is `orky` (forge-cw keeps `forge`); code, `@forge-dev/*`, the SDK, `~/.forge` and `FORGE_*` keep the Forge name, and `Orky.app` keeps bundle id `dev.forge.desktop`, the `Forge Local Signing` certificate and the `Forge` userData folder so macOS grants carry over. It reads `~/.cw/` and `~/.claude/` to show worktree sessions, tasks, PR reviews, accounts, skills, MCPs, and plugins in a visual UI with interactive terminals. Sessions can run on any harness CW supports (Claude Code, Codex, Pi, OpenCode; needs CW 0.3.0).

## Stack

| Layer | Tech |
|-------|------|
| Server | Hono (Node.js) |
| Dashboard | Preact + UnoCSS + Vite |
| Terminal | xterm.js + node-pty (WebSocket) |
| Database | node:sqlite (local) / PostgreSQL (team) |
| CLI | Commander.js |
| Build | Turborepo |
| Tests | Vitest (`packages/core`, `packages/console`, `packages/sdk`, `modules/mod-qa`, `modules/mod-today`, `modules/mod-rady`, `modules/mod-next-release`) plus `packages/console/scripts/check-shared.mjs` |
| Language | TypeScript (strict) |

## Monorepo Structure

```
packages/
  core/       → Hono server, CW reader, PTY manager, harness logins, skills, Liveframe launcher, DB, action runner
  console/    → Preact dashboard
  ui/         → Shared UI components (Terminal, StatusCard, ActionButton, Toast, Modal, Drawer...)
  sdk/        → Module SDK v1 1.3.0 (types, define* helpers, errors, forge-module.schema.json); `pnpm --filter @forge-dev/sdk reference` writes docs/sdk-reference.md
  cli/        → CLI commands (orky init/console/doctor/module install|remove|list|dev|create/project/run); `templates/module` is the scaffold
  platform/   → Entry point and the published package (`orky-cw` on npm with bins `orky` and `orky-cw`, set by `release.yml`; still published as `forge-cw` with its one bin `forge`, since npx needs a single bin or one named like the package), carries CW
  desktop/    → macOS app (personal use, self-signed with `signing-cert`, ad hoc without it): Electron shell, server in the main process, login-shell PATH, menu bar session count; `pnpm --filter @forge-dev/desktop app:install`
modules/
  mod-hello/      — Minimal example manifest
  mod-dev/        — CW wrapper (worktrees, sessions)
  mod-scaffold/   — Project creation wizard
  mod-planning/   — Linear + Notion + diagrams
  mod-design/     — Figma + tokens + wireframes
  mod-qa/         — qa-pilot escalation inbox (PRs that need a human)
  mod-today/      — Daily Linear, Slack and GitHub digest per Claude account, banner on the task list
  mod-rady/       — Rady: every project's sessions on one board (waiting on you, half done, in QA, ready to close) from sessions, live states, review state and PRs that name the ticket; decisions (snooze, pause, discard) and "Where did it leave off?" answers in module storage; bundled, banner off by default
  mod-monoku-os/  — Monoku OS pending work (tickets, requests) and followed tickets in progress, read through the claude.ai connector, banner and page; not bundled, load with `orky module dev`
  mod-next-release/ — Next release: one CW project's next two releases (Linear releases plus a Notion release tracker's headers, ✅ marks shipped, a target before the previous one moves a year on) and your Linear issues in each (in the Linear release, with its label (`{version} Release Candidate` by default) or in the release's section of the Notion tracker, read whole through `keepToolResults`, the last found among your 250 latest issues; each says whether the three agree) by who they wait on (you, others, done) with their status and links to Linear and to the release's header in the Notion tracker (a `#:~:text=` fragment, since the connector gives no block ids); an issue with a CW session (`task-<ID>`, or an older `task-<id>-<title>`) offers Resume or Reopen through `forge.openSession`, one without starts through `forge.startTask` like the start card; read by a headless agent under the project's account; not bundled, load with `orky module dev`
  mod-release/    — Deploy, flags, rollback, changelog
  mod-monitor/    — Health, errors, uptime, costs
tests/integration/ — Cross-package tests (not wired, see Development)
```

Modules follow SDK v1 (`docs/module-authoring.md`, spec in `docs/superpowers/specs/2026-10-26-module-sdk-v1-design.md`). `ModuleHost` (`module-host.ts`) discovers them (bundled, `orky module dev` folders in `<dataDir>/dev-modules.json`, `~/.forge/modules/<dir>`, `~/.forge/modules/node_modules` packages with a `forge` field, `@forge-dev/mod-*` next to Forge; first `id` wins), validates the manifest (`module-manifest.ts`), imports `server.js` into Forge's process and hands each handler a `ForgeContext` (`module-context.ts`) that checks the manifest's permissions, templated from settings (`module-permissions.ts`), on every call. Permissions are a contract, not a sandbox. `module-routes.ts` serves everything under `/api/modules/:id/*` through one dispatcher; `external` actions need a single-use token from `/prepare` (`module-confirmations.ts`) and run on the confirmed `plan`. Jobs (`module-jobs.ts`) and events (`module-events.ts`) are wired in `server.ts` through the host's hooks. The console lists modules under Modules in the sidebar and renders a module's `view.js` with dynamic `import()` in `pages/ModuleView.tsx`; Preact, `@forge-dev/ui` and `@forge-dev/sdk` are shared through the import map the build writes into `index.html` (`vite.shared.config.ts` builds them into `dist/shared/`, `scripts/check-shared.mjs` checks there is one Preact), so module views work in the built console only, not under Vite dev. Modules with a server or view do not load in team mode. Legacy manifests (no `sdk`, no server/view/permissions) still run shell actions through `/api/actions` via `ModuleLoader` (`modules.ts`); mod-qa is one, bundled (`BUNDLED_MODULES`), and mod-today and mod-rady are v1 modules bundled through `BUNDLED_V1_MODULES` (ModuleHost loads them, the legacy loader does not; the packers copy their manifest, `package.json` and `dist/`; `BANNER_OFF_BY_DEFAULT` in `modules.ts` keeps Rady's banner off until switched on), and the QA view imports its panel directly (`pages/Qa.tsx`). `createForgeServer` takes `bundledModulesDir`, which is the repo's `modules/` in a checkout and the package's `modules/` once published (`pack.mjs` copies only the manifest there, plus `package.json` and `dist/` for v1 modules); the bundled copy wins over `~/.forge/modules/mod-qa`.

## Console Architecture

```
App (app.tsx) → Shell (shell.tsx: theme, overlay sidebar signal)
├── useTabManager    → tab state, sessionStorage, keyboard shortcuts
├── useTaskFilters   → project/type/harness filters, derived data
├── useHarnesses     → shared `cw doctor` store, 3 s polling
├── useUsage         → shared usage limit store, 60 s polling
├── useSessionStates → shared session state store, 2 s polling, notifications
├── useKioku         → shared Kioku store (brains, project chains, activity), 60 s polling
├── useTerminalMetrics → context, tokens and cost parsed from terminal output
├── config/types.ts  → TYPE_STYLES (one token per type), QUICK_TYPES, helpers
├── state/startTask.ts → start card / drawer shared input and type override
│
├── TopBar → page pill, session tabs with state glyphs, + menu, need/working/idle counters, budget pill (tightest limit, popover with pace)
├── Sidebar → nav, projects, appearance (limits live in the TopBar budget pill)
├── Views (view: list | accounts | agents | skills | prototypes | qa | memory | infra | phone | module:<id>)
│   ├── TaskList → Lane (sessions that need you, J/K/Enter/R) beside the board: ModuleBanners, StartCard, ProjectBanner, Today list (TaskRow with MemoryPill, DoneRow folded under D)
│   ├── Accounts → AccountCell, AccountLimits, AddAccountForm, DeviceLoginPanel
│   ├── Skills (rail with Skills | Plugins tabs + editor/create/explore pane, plugin/propose/add-plugin pane)
│   ├── Prototypes → Liveframe frames: create, pull, push, open an agent in a frame
│   ├── Infra → Docker stacks matched to sessions, unused images, loose volumes, build cache, Stop/Remove/Protect
│   ├── Phone → Phone access steps (Tailscale, listener, HTTPS, pairing QR), keep awake, paired devices
│   ├── Memory → Kioku brains by tier or a project's chain, recent writes, opens `kioku web` in a new tab
│   ├── Qa → mod-qa escalations for a CW project: gates, checks, findings, visual changes (images read with gh)
│   └── ModuleView → a v1 module's view.js, error boundary, ModuleSettings drawer
├── Tabs layer (kept mounted, hidden on the list)
│   └── TaskDetail → state line, serif title, figures with context ring, right panel (agent rooms for Claude Code, links, session, memory, Mark done), framed xterm terminal with Restart
├── NewTask (right drawer, ui `Drawer`) → HarnessPicker
├── CommandPalette (⌘K, /)
├── CreateProjectModal → DirectoryPicker
└── CloseTaskDialog (shared by TaskRow and TaskDetail)
```

## Key Files

### Core
- `packages/core/src/server.ts` — Main Hono app, mounts every route group and the guard/auth middleware
- `packages/core/src/start.ts` — `startForge`: database, server, console, listen, terminal WebSocket; shared by the npm entry (`packages/platform/src/index.ts`) and the desktop app (`packages/desktop/src/main.ts`, which reuses a Forge already on the port or moves to a free one)
- `packages/core/src/cw-reader.ts` — Reads ~/.cw/ (sessions, projects, accounts, skills, MCPs, stack detection)
- `packages/core/src/cw-routes.ts` — CW API endpoints (spaces, start, done, accounts, logins, projects, git)
- `packages/core/src/pty-manager.ts` — node-pty session manager with idle cleanup
- `packages/core/src/pty-routes.ts` — WebSocket server for terminal sessions
- `packages/core/src/general-sessions.ts` — General sessions have no `session.json`; kept in `<dataDir>/general-sessions.json` (7 days) so a reconnect relaunches them; closing the tab only kills the PTY, Mark done (`/api/cw/done`) forgets one; `noteHook` keeps the Claude Code conversation (`harness_session_id`, `transcriptPath` from SessionStart, so a relaunch passes `--resume` while the transcript exists) and the first prompt (`firstPrompt`, the label of an unnamed one); one without a folder runs in `<dataDir>/general`, not the home folder (`launchCwd` in `pty-manager.ts`)
- `packages/core/src/session-state.ts` — `StateTracker`: a live terminal's state (working, waiting, permission, error, exited, idle), read when the output settles; `state-classifier-local.ts` holds the Claude Code rules (latest marker wins, fixtures in `__fixtures__/terminal/claude`), `state-classifier-jev.ts` the optional TypeSafe Jev classifier; `terminal-screen.ts` keeps each terminal's screen in `@xterm/headless`, and that screen is what Jev reads, not text stripped from the raw stream; Claude Code sessions Forge launches report through hooks instead (`claude-hooks.ts`: `~/.forge/hooks/claude-<port>.json` loaded with `--settings`, `http` hooks plus a `curl` one for SessionStart, a token per session in `FORGE_HOOK_TOKEN`), and `StateTracker.hookEvent` lets the screen only set `error`, an interrupted turn's `waiting` and a granted permission's `working` while hooks drive a session
- `packages/core/src/subagents.ts` — `SubagentTracker`: a Claude Code session's subagents from its hooks (the main agent's `Agent` call gives the task, `SubagentStart` the id, a subagent's own `PreToolUse` and `PermissionRequest` carry its `agent_id`, `SubagentStop` the end and the transcript path); a mid-turn `UserPromptSubmit` is a subagent's answer reaching the main agent, `SubagentHandback` is Claude Code's plumbing, and helpers that only send a stop are ignored; `toolTarget` keeps a short pointer (a file name, a pattern, a command's first words) and never tool output; `readSubagentTranscript` reads a subagent's prompt, tool calls and answer (the `SubagentHandback` message)
- `packages/core/src/db.ts` — SQLite database layer (`db-postgres.ts` and `db-factory.ts` for team mode)
- `packages/core/src/runner.ts` — Command execution with streaming
- `packages/core/src/action-params.ts` — `validateParams`: an action's declared params, matched in full, mapped to `FORGE_PARAM_*` env vars
- `packages/core/src/modules.ts` — Legacy manifest discovery for `/api/actions` (`~/.forge/modules`, plus the bundled modules, which win)
- `packages/core/src/module-host.ts` — SDK v1 module discovery, loading, status, reload, dev folders, settings; `module-manifest.ts` (schema, semver, settings validation), `module-permissions.ts` (templated grants, realpath checks), `module-context.ts` (the permission-checked `ForgeContext`), `module-routes.ts` (dispatcher, settings, actions with prepare/token, SSE, notifications, view.js), `module-confirmations.ts`, `module-jobs.ts`, `module-events.ts`, `module-install.ts` (manifest preview with `npm pack --ignore-scripts`, install args, `ModuleInstaller` behind the console's Add a module and Remove); fixtures in `packages/core/test/fixtures/modules/`
- `packages/core/src/cw-start.ts` — `prepareStart` and headless launch of a CW session, shared by `/api/cw/start` and modules' `ctx.cw.start`
- `packages/core/src/module-cw.ts` — The `cw` permission's context: `ctx.cw.start` and `ctx.sessions.send`
- `packages/core/src/agent-runner.ts` — `ctx.agent.run`: a headless agent run with the prompt on stdin and MCP tools only; `keepToolResults` switches to `stream-json` and returns those tools' raw results, reading a result Claude Code saved to a file only from the run's own `<config>/projects/<cwd>` folder, which is removed with the run
- `packages/core/src/claude-connectors.ts` — An account's claude.ai connectors: `GET https://api.anthropic.com/v1/mcp_servers` with the account's OAuth token (read like `usage-claude.ts`), beta `mcp-servers-2025-12-04`, the endpoint Claude Code itself calls (undocumented); eligible rows only, `connected_with_error` as `needs_auth`, 5 min cache per config dir, last good list kept on failure, `disableClaudeAiConnectors` in the account's settings turns it off
- `packages/core/src/cw-doctor.ts` — Shared `cw doctor --json` client, `CW_HARNESS` stripping, context tokens
- `packages/core/src/usage.ts` — Usage limit windows per account and harness: normalisation, severity, 45 s cache, stale fallback (`usage-claude.ts` reads the keychain and Claude's OAuth usage endpoint, `usage-codex.ts` asks the Codex app server over JSON-RPC)
- `packages/core/src/harness-capabilities.ts` — Capability table (CW does not expose it)
- `packages/core/src/harness-models.ts` — `createModelLister`: an account's models on a harness, read live (Claude: `GET https://api.anthropic.com/v1/models` with the account's OAuth token plus the `opus`/`sonnet`/`haiku`/`fable` aliases; Codex: the app server's `model/list`; OpenCode: `opencode models` under the account's config env), 10 min cache, 1 min after a failure, last good list kept, the aliases (Claude) or nothing (others) as fallback
- `packages/core/src/start-instructions.ts` / `start-instructions-routes.ts` — Start instructions (local mode only): per account and project, text plus Notion page links (`notion.so`, `notion.com`, `*.notion.site`) in `<dataDir>/start-instructions.json`; composed into the file CW pastes into a new `cw work` prompt (`~/.cw/accounts/<a>/templates/start.md`, or a project's `~/.cw/sessions/<p>/START.md`, which replaces its account's); a link is read with `runAgent` and `notion-fetch` (`keepToolResults`, verbatim) under the scope's account, held as a candidate until `keep`, the old snapshot kept on failure; saving an account with `importLegacy` moves its `work_init.md`/`work_resume.md` to `templates/backup/`; console: `components/StartInstructions.tsx` (drawer from Accounts and ProjectBanner), `config/startInstructions.ts` (line diff, token estimate)
- `packages/core/src/git-branches.ts` / `project-settings.ts` — A task's base branch: `<dataDir>/project-settings.json` keeps each project's `baseBranch`; `startBaseResolver` (used by `/api/cw/start` and modules' `ctx.cw.start`) takes the start's `base`, else the project's, checks the name (`checkBaseName`) and that `origin` has it, and the pending session's `startBase` becomes `--base` in `buildLaunch` (only before CW writes `session.json`); `readRemoteBranches` (60 s cache) and `searchBranches` suggest up to 20 while typing; console `components/BranchInput.tsx` (datalist, ↻ runs `git fetch origin --prune`) in the project banner's Base branch and New task, `config/branches.ts`
- `packages/core/src/agent-profiles.ts` — Agent profiles (id, name, harness, optional model; up to 32) and the profile each session type (task, review, loop, general) starts on, `<dataDir>/agent-profiles.json`; a loop's profile runs on Claude Code
- `packages/core/src/login-manager.ts` — Hidden PTYs for headless logins
- `packages/core/src/api-key-login.ts` — API key import over stdin
- `packages/core/src/origin-guard.ts` — Same-machine check for HTTP and terminal WebSockets, `FORGE_HOST` bind address; a request carrying `X-Forwarded-For`, `Forwarded` or `X-Forwarded-Host` is never local without a token
- Phone access (spec `docs/superpowers/specs/2026-12-11-phone-access-design.md`, plan in `docs/superpowers/plans/`, prototype `docs/design/visions/phone/mobile-v2.html`), local mode only and off by default: `keep-awake.ts` (`KeepAwake`: `caffeinate -s -w <pid>`; mode `sessions` holds while a session works, 20 min after, or waits, up to `waitingHours` (2, 4, 8, 12 or null for no limit), mode `always` whenever on power; `batteryWhileWorking` adds `-i` while a session works so it holds on battery too), `phone-settings.ts` (`<dataDir>/phone.json`: access, keep-awake, its mode, hours and battery switch), `phone-devices.ts` (one-time 6-digit pairing code, 5 min, 5 tries; device tokens stored as SHA-256 in `<dataDir>/devices.json`, `forge_device` cookie, revoke, push subscriptions), `tailscale.ts` (IP, DNS name, `tailscale serve` on 443; `tailscaleCli` adds `--socket` for a user daemon at `~/.forge/tailscale/tailscaled.sock` or `FORGE_TAILSCALE_SOCKET`, and a userspace daemon (`TUN: false`) makes the listener bind 127.0.0.1, reached only through serve), `phone-gateway.ts` (the second listener's fetch: `/pair`, device or bearer auth, `phoneAllowed` allowlist, CSRF origin check, forwards in-process to the main app as a loopback request without origin, cookies or forwarded headers, setting `x-forge-device`), `phone-access.ts` (`PhoneAccess`: turns the listener on the Tailscale IP at port + 1 on and off, sets up and removes the serve entry it made, pairing code with QR SVG; `FORGE_PHONE_HOST` overrides the IP), `phone-routes.ts` (`/api/phone/*`), `phone-session-routes.ts` (conversation, reply, permission answer, Remote Control under `/api/cw`), `conversation.ts` (a Claude Code transcript as user, agent and tool items, the last 4 MiB), `permission-prompt.ts` (the numbered options of Claude Code's permission dialog from the screen), `choice-menu.ts` (any other Claude Code menu, anchored on its footer: folder trust, AskUserQuestion; options, details, the selected row, `multi` for checkboxes, `typed` for Type something else; fixtures `trust-menu.txt` and `ask-question.txt`), `remote-control.ts` (`/remote-control`'s Enable choice and link, fixture `__fixtures__/terminal/claude/remote-control.ansi`), `push.ts` (`PushNotifier`: VAPID keys in `<dataDir>/push.json`, label and state only, 10 s coalescing); `StateTracker` has `onChange`, `readScreen` and `permission` detail, and `createForgeServer` fans changes out through `stateListeners`
- `packages/core/src/auth.ts` — Token for Forge reachable from other machines: `bearerAuth` takes `Authorization: Bearer` or the `forge_token` cookie, `/auth?token=` sets that cookie (HttpOnly, SameSite=Strict), the terminal WebSocket checks it too (`isAuthorized`), and `remoteAuthProblem` makes `createForgeServer` and the npm entry refuse a non-local Forge without a token of 16+ characters
- `packages/core/src/skill-routes.ts` — Skills CRUD per scope, skills.sh search and install; every edit or delete first copies the skill to `<dataDir>/skill-backups` (newest 10 kept)
- `packages/core/src/plugin-finder.ts` — `parsePluginQuery` and `createPluginFinder`: what was pasted into Add a plugin, looked up in the known catalogs first, then on GitHub with `gh api` (`.claude-plugin/marketplace.json` of a repo, code search for names; repos read once in 10 min)
- `packages/core/src/plugins.ts` — Claude Code plugins per config dir (global and each account): installs, skills from `plugin.json` (each with its `/<plugin>:<skill>` command unless `user-invocable: false`), commands from `commands/*.md`, repository matched to a CW project by git remote, marketplaces and their catalogs
- `packages/core/src/kioku.ts` / `kioku-routes.ts` — Kioku reader and launcher: kioku answers for the chain of the folder it runs in, so each brain's kinds (`namespace list`) and writes (`brain log`) are read from its own folder and each CW project's chain from the project's (`brain list`), six at a time, kept 5 min and served stale while the next reading runs; one `kioku web --json --no-open` child whose address (token included) the console opens in a new tab; `save` runs `kioku page save` in the brain's folder with the body on stdin (`createRunner` takes an `input`) and `envWithoutHost()` from `cw-doctor.ts`, so the commit is not signed as an agent's; `createBrain`, `addArea` and `linkProject` (which makes the brains the machine does not know first, since kioku links only known brains without a terminal) run the same way, and `publish` runs in a PTY (`createTerminalRunner`) because kioku keeps it for a person at a terminal; the route needs `understood: true` from the console's warning; `kioku-versions.ts` reads releases with `gh api repos/monoku/kioku/releases` (the repository is private; 10 min cache, last list kept when gh fails), checks `kioku update <v> --check` without a terminal, installs `kioku update <v>` and toggles labs (`kioku config set labs.<name>.enabled`) in the PTY, passes `kioku labs list` on as it comes (null when the verb is missing), and works out each account whose kioku plugin (`installsOf` in `plugins.ts`) has another major than the tool, with the release or plugin update that fixes it; every answer carries the command it runs, shown as `kioku …`
- `packages/core/src/liveframe.ts` / `liveframe-routes.ts` — Liveframe frames in `~/liveframe/<project>/<frame>` through the `lf` CLI (new, pull, push); reads only the API base from `~/.liveframe/config.json`
- `packages/core/src/voice.ts` / `voice-routes.ts` — Voice input: finds `whisper-cli` on PATH (kept once found), downloads the multilingual `small` model to `<dataDir>/models/ggml-small.bin` through a `.part` file (`FORGE_WHISPER_MODEL` overrides the path), transcribes a 16 kHz mono WAV with `-l <auto|code> -nt -np` and drops `[BLANK_AUDIO]`-style markers
- `packages/core/src/docker-api.ts` / `docker-infra.ts` / `infra-routes.ts` — Docker infra: the socket (`FORGE_DOCKER_SOCKET`, then Kiri's `~/.kiri/run/docker.sock`, then `/var/run/docker.sock`) and a small Engine API client over `node:http`; `buildReport` (pure, tested) groups `/system/df` containers into stacks by compose project (folder from `working_dir` or `com.supabase.cli.workdir`), matches them to CW sessions and projects and gives a verdict (orphan, idle, in-use, stopped; a running stack is never orphan for lack of a session), plus unused images, loose volumes and build cache; Mounts come from `/containers/json` because Kiri leaves them out of `/system/df`; actions act only on ids the last reading listed, removals need `confirm: true`, protected volumes (`<dataDir>/infra.json`) are never removed, images never forced; mounted in local mode only; `readDockerContext` reads the CLI's current context from `~/.docker` and the status's `cli` says whether it points at Infra's socket, `POST /use-context` switches it (`useDockerContextFor`), and `PTYManager.baseEnv` gives every session `DOCKER_HOST` for Infra's socket; spec in `docs/superpowers/specs/2026-12-07-docker-infra-design.md`
- `packages/core/src/session-envs.ts` — Session environments: per project (`<dataDir>/session-envs.json`) the project's own Postgres and Redis containers (found by `detect` in the Infra report's stacks), the source database and variable templates; `createTemplate` clones the source into `orky_tpl_<project>` (refused while anything is connected to the source), `provision` (called by `/api/cw/start` for task and review sessions) clones the template into `<project>_<session>` and takes the lowest free Redis index 1–15, writing the resolved variables to `<dataDir>/session-envs/<project>__<session>.json` (0600; passwords read from the container); `PTYManager.sessionEnv` adds them to the agent's environment on every spawn; `teardown` (called by `/api/cw/done`) drops the database and `test_<database>` `WITH (FORCE)` and flushes the index; `overview` gives every CW project a state (on, off, ready with a running Postgres, stopped, compose with a Postgres service nobody started from `composeWithPostgres`, none), `startPostgres` starts a project's stopped Postgres and Redis containers, or runs `docker compose -f <file> up -d <postgres> [<redis>]` in the project's folder against Orky's socket (`composeUpWith`, `DOCKER_HOST`), `ensurePostgres` starts a configured project's saved Postgres and Redis containers when stopped (called by `createTemplate` and `provision`) and waits for `pg_isready`, `turnOn` starts the Postgres when needed and waits for `pg_isready`, then detects, picks the container's `POSTGRES_DB`, maps the names in the repo's `.env.example`/`.env` (`readEnvNames`, names only) to pieces (`suggestVars`), makes the base copy and switches on (left off with the error when the copy is refused), and `refreshStale` (hourly from `server.ts`) remakes base copies older than `refreshDays` (default 7, `copiedAt` set by `createTemplate`) when nothing uses the source; SQL runs as `psql` inside the container through `dockerExec` (`docker-api.ts`, Engine API exec with `demux`)
- `packages/core/src/task-review.ts` — A task's review state: git snapshot, base branch, the open and merged pull requests of the branch via `gh` (`prs`, up to 20, closed ones left out, each kept only when its head shares HEAD's history; plus those GitHub finds holding the task's own latest commit (`gh pr list --search <sha>`, skipped while HEAD is still on the base), for teams that open them from other branches such as `merge/<task>-to-dev`; `pr` is `mainPullRequest`, the newest open one else the newest; a review session's own pull request), with title and author, GitHub link, close warnings (injected command runner)
- `packages/core/src/editors.ts` — Editor detection (PATH, macOS apps) and opening a worktree
- `packages/core/src/cw-install.ts` — Installs or updates the CW the npm package carries (`install.sh --no-shell`), leaves a CW installed by hand alone, puts `~/.cw/bin` on PATH; `.forge-cw.json` in `~/.cw` records what it installed
- `packages/platform/scripts/pack.mjs` / `bundle-cw.mjs` — `prepack`: builds, bundles the server with esbuild, copies the console, the bundled modules (`modules/`: manifest, plus `package.json` and `dist/` for v1 modules) and the CW commit pinned in `cw.lock.json` (`FORGE_CW_SOURCE`, `FORGE_CW_REF` override it); `.github/workflows/cw-bump.yml` moves the pin (daily or on CW's `cw-updated` dispatch), raises the patch version and merges; `release.yml` publishes every push to `main` that changes what the package ships: it raises the patch when npm already has the version (a version raised by hand is published as is), starts the packed tarball until `/api/health` answers, commits the version with the CHANGELOG section and a `v` tag, then publishes (trusted publishing); then republishes the same tarball as `orky-cw` (allowed to fail without blocking forge-cw); its `mac-app` job then builds `Orky.app` (`packages/desktop/scripts/pack.mjs`, signed with the `FORGE_SIGN_P12` certificate so macOS keeps its permissions across versions) on a macOS runner from that tag, starts it until `/api/health` reports the version, and attaches `Orky-<version>-mac-arm64.zip` to the version's GitHub Release (created with the CHANGELOG section); run by hand, it rebuilds the app for main's version
- `packages/core/src/test-git.ts` — Fixture repositories for tests, isolated from the global git config (not built)

### Console
- `packages/console/src/app.tsx` — Root component, tab/filter/view orchestration, the browser tab title (`docTitle`)
- `packages/console/src/config/types.ts` — Shared type styles, helpers (single source of truth)
- `packages/console/src/styles/theme.css` — Design tokens (dark/light), keyframes, responsive rules, reduced-motion guard; the look is Aurora+ (night indigo, Bricolage Grotesque display in `--serif`, Onest, DotGothic16 digits in `.led` wells): type colour fills (`--type-*`, `.tblk`, `.tchip`, `TypeStyle.vars`), state outlines and `.sticker`s, projects get `--project-N` from `projectHue(name)`; mockups in `docs/design/visions/vivid/`
- `packages/console/src/hooks/useTabManager.ts` — Tab state, persistence, keyboard shortcuts
- `packages/console/src/hooks/useTaskFilters.ts` — Filter state, derived data
- `packages/console/src/hooks/useHarnesses.ts` — Shared harness store, 3 s polling
- `packages/console/src/hooks/useUsage.ts` — Shared usage limit store, 60 s polling while the tab is visible
- `packages/console/src/hooks/useSessionStates.ts` — Shared session state store, 2 s polling (15 s while hidden), listeners for sessions that start needing the user; `state/notifications.ts` holds the browser notification switch
- `packages/console/src/components/AccountLimits.tsx` — A harness row's limit meter on the Accounts page
- `packages/console/src/components/TaskCard.tsx` — TaskRow (state glyph, state and wait, git status, verb), DoneRow, TypeTile
- `packages/console/src/components/Lane.tsx` — The need-you lane: `.aurora` behind the header, numbered LED slots, `StateSticker` per card, cards oldest first, live counters on one shared clock (`useNow`), J/K/Enter/R on `window`, ignored while typing (`isTypingTarget`)
- `packages/console/src/components/ProjectBanner.tsx` — Project info (stack, MCPs, delete)
- `packages/console/src/components/TopBar.tsx` — Always-visible bar: page pill, session tabs with state glyphs, + menu, need/working/idle counters, budget pill (tightest limit as ten cells, popover with every window and its pace)
- `packages/console/src/components/Sidebar.tsx` — Nav, projects, appearance switch (no limits any more, see the TopBar pill)
- `packages/console/src/config/limits.ts` — `windowMs`, `windowPace` (elapsed share, ahead, runs-out time), `tightest` and `warmTone` (`--run`, `--state-wait`, `--state-err`), used by the top bar pill, `UsageMeter` pace marks and the context ring
- `packages/console/src/components/Key.tsx` — Keycap hint; `hooks/useNow.ts` is the shared clock for live wait counters
- `packages/console/src/config/lane.ts` — Lane logic (who needs you, order, counters, row verbs), tested with Vitest
- `packages/ui/src/StateGlyph.tsx` — State glyph (working, waiting, permission, error, idle, exit); the console's `Dot` wraps it, `components/StateSticker.tsx` puts it in a tilted state tag
- `packages/console/src/components/StartCard.tsx` — Start card, type inference line (`config/inference.ts`); its start is `quickStart` in `config/quickStart.ts` (harness, ticket token and login checks that send it to New task, default MCPs, `/api/cw/start`, toasts), shared with module views' `forge.startTask` through `startRequest` in `state/moduleNav.ts`
- `packages/console/src/components/CommandPalette.tsx` — ⌘K palette
- `packages/console/src/hooks/useTerminalMetrics.ts` — Status line parsing for context, tokens and cost
- `packages/console/src/components/HarnessPicker.tsx` — Harness selector and unavailable reasons
- `packages/console/src/components/ModelPicker.tsx` — Model combobox over `/api/cw/models` (Default first, any typed name through `Combobox`'s `allowCustom`), used by New task and the start card; `hooks/useModels.ts` holds the model lists and the agent profiles store (`agentConfig`, loaded at app start), `config/models.ts` `pickHarness`/`pickModel` (the pick, then the type's default profile, a model only on its own harness), `harnessReady`, `modelApplies`, `readyProfiles`, `modelOptions` and `reviewerHarnesses`
- `packages/console/src/pages/Agents.tsx` — The Agents page: the Starts on table (a default profile per session type), profiles to add, edit and remove with the live model list, suggested profiles; the start card's Agent pick (`startProfile`, `CUSTOM_AGENT` in `state/startTask.ts`) and New task's profile chips use them
- `packages/console/src/components/SecondOpinion.tsx` — TaskDetail's Second opinion: a review of one of the task's open pull requests (picked when there are several) on another ready harness (the review default first), 409 opens the open review
- `packages/console/src/components/PullRequests.tsx` — TaskDetail's Pull requests block for tasks and reviews (number and title linked, then `prFacts` from `config/review.ts`: base, state, checks, review, author); `rowStatus` names two and counts the rest
- `packages/console/src/pages/TaskList.tsx` — Main task list page
- `packages/console/src/pages/NewTask.tsx` — New task drawer (type, account, project, harness)
- `packages/console/src/pages/TaskDetail.tsx` — Terminal + git stats + MCP info
- `packages/console/src/pages/Accounts.tsx` — Account cards, Connect flows, account removal
- `packages/console/src/pages/Skills.tsx` — Skills browser/editor, "create with AI" session
- `packages/console/src/pages/SkillPlugins.tsx` — Plugins rail grouped by marketplace, plugin pane (versions per account, available update, Update, Uninstall, Install, read-only skills), Add a plugin search (one box: GitHub link, owner/repo, `name@marketplace`, a `/plugin` command or words, through `GET /api/skills/plugins/find`; Install passes the found `source`), Propose a skill form (`config/plugins.ts` builds the task); each plugin's commands and skills get Run… (`components/RunCommand.tsx`, also used by Memory's labs), which picks a live Claude Code session of an account with the plugin
- `packages/console/src/pages/Memory.tsx` — Kioku brains by tier or one project's chain (the task filter's project), recent writes, Open viewer; `hooks/useKioku.ts` is the shared store (60 s polling) and `chainFor(project)`; `components/MemoryPill.tsx` is the task row's pill, `components/NewMemory.tsx` the New memory drawer (`PAGE_TYPES` in `config/types.ts` holds each type's sections), `components/BrainForms.tsx` New brain, Give it a brain, Add area and Publish, and TaskDetail's `MemoryPanel` the chain plus Remember…; `components/KiokuVersions.tsx` is the version card (Try, Update, Back to stable through the `TryVersion` check-then-install modal), the plugin major mismatch warning and the labs card; releases and labs live in `kiokuReleases` and `kiokuLabs` in `useKioku.ts`, loaded by `loadKiokuVersions` only while Memory is open
- `packages/console/src/pages/ModuleView.tsx` — A module's page: dynamic import of its `view.js`, error boundary, disabled and removed states, settings button; `hooks/useModules.ts` (10 s poll), `hooks/useModuleNotifications.ts` (5 s poll, red and grey counts), `config/moduleClient.ts` (`PanelClient`), `components/ConfirmAction.tsx` (the confirmation for `external` actions), `components/ModuleSettings.tsx` (settings form from the schema), `components/AddModule.tsx` (the Add a module drawer, opened from the sidebar's + or ⌘K through `addModuleOpen`)
- `packages/console/src/pages/Prototypes.tsx` — Liveframe launcher: local frames, create/pull, push, Open agent (a general session in the frame folder)
- `packages/console/src/hooks/useTaskReview.ts` — Shared review state per session; TaskDetail's active tab polls every 60 s
- `packages/console/src/components/ModuleBanners.tsx` — Module banners above the task list (`view.banner` bundles, dynamic `import()`, per-module switch)
- `packages/console/src/state/moduleNav.ts` — `requestSession` and `requestPage`: a module view asks the app to open a session tab or a page (used by `config/moduleClient.ts`)
- `packages/console/src/components/TaskLinks.tsx` — Linear/Notion ticket, GitHub and Open in editor buttons
- `packages/console/src/components/VoiceButton.tsx` — The microphone in the terminal bar, the start card's field and New Task's description or loop prompt, Add project's description, New skill's description and Propose a skill's text (also right ⌥: hold to talk, tap to toggle; an open `aria-modal` dialog takes it from buttons behind it) and language picker plus the setup dialog (install command, model download with progress); `config/voice.ts` holds the status signal, the language (localStorage) and the browser-side WAV conversion (`AudioContext` at 16 kHz), the install command uses the shared `components/Command.tsx` chip, and the text reaches the terminal through ForgeTerminal's `pasteRef` (xterm `paste`, never Enter)
- `packages/console/src/components/VoiceCommand.tsx` — Start by voice: ⇧ + right ⌥ (hold or tap), V or ⌘K's Start by voice; `config/voiceCommand.ts` reads the transcript with rules (type, project by sound key and edit distance, account after "cuenta", harness, model, skip permissions, ticket id, PR number, clipboard) and is tested with Vitest; the card starts through `/api/cw/start` after 3 s unless Esc. Recording and the right ⌥ handling live in `hooks/useDictation.ts`, shared with `VoiceButton` (which leaves ⇧ + right ⌥ to the spoken start)
- `packages/console/src/pages/Phone.tsx` — The Mac's Phone page: steps from `phoneSteps` and the awake line from `awakeLine` (`config/phone-access.ts`), Turn on, HTTPS through `tailscale serve`, Pair a phone (QR and 6 digits), keep awake, devices with rename and Revoke
- `packages/console/src/phone/` — The phone layout, a second Vite entry (`phone.html`, served for `/phone` and `/phone/*` by `start.ts`, web app manifest `public/phone.webmanifest`, worker `public/phone-sw.js` for push, icon `public/orky-180.png`): `phoneApi.ts` (`phoneFetch`: 401 → pairing, no answer or 502–504 → the not-reachable banner; routes `/phone`, `/phone/s/<p>/<s>`, `/phone/s/<p>/<s>/screen`), `store.ts` (its own pollers and actions), `config.ts` (`phoneSections`, `allTasks`, `ageText`, `phoneStartFrom`, `mergeConversation`, `lastAgentLine`, `composerMode`, `toolBlock`, `blockText`, `pushState`, tested), `NeedsList.tsx`, `Conversation.tsx`, `ScreenView.tsx`, `NewTaskSheet.tsx`, `ToolsSheet.tsx`, `Pairing.tsx`, `push.ts`
- `packages/console/src/pages/Infra.tsx` — The Infra page (mockups in `docs/design/visions/infra/`, built from cleanup-brief with control-room's instruments): one headline sentence, the reclaim panel (LED total, a 72-cell disk meter kept vs can go, runtime, containers and disk instruments), "Do these, in order" steps (orphans, idle stacks, unused images and loose volumes with Pick which checkboxes, build cache) and stacks by CW project with container pips; red (`CAN_GO`) always means can go, amber idle, green in use; one confirmation listing what a removal takes; `config/infra.ts` (steps, headline, meter cells, project groups, removal plans, `formatBytes`, `infraBadge`, tested), `hooks/useInfra.ts` (5 min polling for the sidebar's count, 30 s while the page is open)
- `packages/console/src/components/SessionEnvsPanel.tsx` — The Infra page's Session environments: every CW project with a Postgres in Docker as a compact row with one Turn on (running, stopped or compose-only), the rest folded in a `<details>`; Set up by hand opens the form: detect, source database, Redis, and a variables editor: a name plus what it holds from `VAR_KINDS` (`kindOf` in `config/infra.ts`), Custom alone showing a value with piece buttons that insert at the cursor, a live preview of what a sample session gets from `previewVar`/`sampleDb` in `config/infra.ts`), each project's base copy (the server's `orky_tpl_<project>`) with Make base copy/Refresh copy, Settings, its on/off switch and its session databases with size, state and Drop; `announceSessionEnv` in `hooks/useInfra.ts` toasts what `/api/cw/start` made
- `packages/console/src/components/CloseTaskDialog.tsx` — Confirmation before closing a task that could lose work
- `packages/console/src/components/AgentRooms.tsx` — The session page's agent rooms: an isometric building (SVG strings per room, so a room's markup changes only when its subagent does; ids prefixed per instance because tabs stay mounted), the list under it and the hover card; `config/agentRooms.ts` holds room assignment (`assignRooms`), role hues and states, `hooks/useSubagents.ts` polls every 2 s while the tab is active, `components/SubagentDrawer.tsx` shows one subagent's prompt, steps and answer; styles under `.ar-bld` in `theme.css`; mockups in `docs/design/visions/agent-rooms/`

## Development

```bash
pnpm start            # Install + build + launch on http://localhost:3000 (one command)
pnpm dev              # Watchers: tsc --watch for packages, Vite for console (no API server)
pnpm build            # Build all
pnpm test             # Run all tests (packages/core, packages/console, and modules/mod-qa: tsc + vitest)
```

`pnpm dev` does not start the API. Vite serves the console on `:5173` and proxies `/api` and `/ws` to `:3000`, so run `FORGE_NO_OPEN=1 node packages/platform/dist/index.js` alongside it and restart that after core changes.

`pnpm pack` in `packages/platform` assembles the published package (`forge-cw`; `release.yml` republishes the same tarball as `orky-cw`); a checkout never installs CW, only the published package does.

`tests/integration/` is not run by any script, and running it directly fails because the root has no `hono` dependency.

### Environment

- `FORGE_PORT` — listen port (default 3000)
- `FORGE_HOST` — listen address; a non-loopback one turns the same-machine check off and requires `FORGE_AUTH_TOKEN` (see `origin-guard.ts`, `auth.ts`)
- `FORGE_DB_URL` — team mode (PostgreSQL); needs `FORGE_AUTH_TOKEN`
- `FORGE_AUTH_TOKEN` — required whenever Forge is reachable from other machines; browsers sign in at `/auth?token=…`, scripts send `Authorization: Bearer`
- `FORGE_NO_OPEN=1` — do not open the browser on start
- `FORGE_LIVEFRAME_ACCOUNT` — CW account for Liveframe agents (default `monoku`)
- `FORGE_SKIP_CW_INSTALL=1` — the published package does not install or update CW
- `FORGE_STATE_CLASSIFIER=jev`, `TYPESAFE_API_KEY`, `FORGE_JEV_MODEL` — send unsure terminal screens to TypeSafe Jev (off by default; terminal text leaves the machine)
- `FORGE_JEV_SHADOW=1` — with Jev on, ask about every screen and never apply the answer (to compare it with the local rules)
- `FORGE_WHISPER_MODEL` — path of the Whisper model for voice input (default `<dataDir>/models/ggml-small.bin`)
- `FORGE_DOCKER_SOCKET` — Docker socket for the Infra page (default: Kiri's `~/.kiri/run/docker.sock`, then `/var/run/docker.sock`)
- `FORGE_STATE_LOG` — JSONL file of every Jev call: both answers, latency, outcome, the screen sent (`state-log.ts`)
- `FORGE_PHONE_HOST` — address the phone listener binds instead of the Tailscale IP (testing on a LAN)
- `FORGE_TAILSCALE_SOCKET` — socket of a `tailscaled` run as the user (default `~/.forge/tailscale/tailscaled.sock` when it exists)

## API Endpoints

### CW (`/api/cw`)
- `GET /spaces` — List all sessions (sorted by last_opened)
- `GET /session/:project/:sessionDir`, `GET /notes/:project/:sessionDir` — One session (also a general one, or one launched headless that CW has not written yet, kept 15 min in `cw-start.ts`), its notes
- `GET /projects` — List registered CW projects
- `POST /register-project`, `POST /move-project`, `POST /delete-project`, `GET /browse-dirs` — Project management
- `GET /accounts` — List CW accounts
- `POST /accounts` — Create an account (optional harness, provider, model)
- `DELETE /accounts/:name` — Delete an account
- `POST /accounts/:name/login`, `GET|DELETE /accounts/:name/login/:harness` — Headless device login (codex)
- `POST /accounts/:name/api-key` — Import an API key over stdin (codex)
- `GET /harnesses` — `cw doctor --json`, per-harness capabilities, Linear/Notion token presence
- `GET /models?account=&harness=` — `{ harness, source: live|fallback, models: [{ id, label, description?, group?, isDefault? }], detail }` (`?fresh=1`); never a credential
- `GET|PUT /start-instructions/:kind/:name` (kind `account` or `project`; local mode only) — `{ scope, config, inherits, legacy, file, composed }`; PUT `{ text, links: [{ url, title? }], importLegacy? }`; `POST …/refresh {url}` reads the page and answers `{ snapshot, previous, title, readAt }` without saving (502 when it cannot), `POST …/keep {url, discard?}` keeps or drops it
- `GET /branches/:project?q=&fetch=1` — `{ repoDefault, branches: [{ name, at }], fetchError? }`, origin's branches matching every word of `q` (none without one), newest first, 20 at most
- `GET|PUT /project-settings/:project` — `{ baseBranch, repoDefault }`; PUT `{ baseBranch: string | null }`, 400 when `origin` has no such branch
- `GET|PUT /agents` — `{ profiles: [{ id, name, harness, model? }], defaults: { task|review|loop|general: profileId } }`
- `GET /usage` — Usage limit windows per account and harness (45 s cache, `?fresh=1`); percentages only, never a credential
- `GET /tools?project=X&account=Y`, `GET /mcps` — MCPs + plugins Claude Code loads for a project under an account (the project's by default); `/tools` adds `claudeAi` (`{ state, detail, connectors: [{ name, status, tools }] }`, `?fresh=1`)
- `GET /detect/:project` — Stack detection (framework, test runner, tools)
- `GET /git/{status,log,branch,diff}/:project/:sessionDir` — Git info
- `POST /start` — Start a task, review, loop, general or create session (spawns cw command); a general session takes `directory` and `task` to run in any folder under a name; `disabledMcps` (Claude Code only) starts it without those MCPs' tools; a task takes `base` (else the project's base branch), 400 when `origin` has no such branch
- `POST /done` — Runs `cw <work|review|loop> --done` and waits; `500 { error }` when CW fails; a general session (with `sessionDir`) kills its PTY and is forgotten, without running CW
- `GET|PUT /session/:project/:sessionDir/mcps` — One Claude Code session's turned-off MCPs (`session-mcps.ts`): `{ disabledMcps, launched }`, where `launched` is the list its live terminal started with (`PTYManager.launchedMcps`, null without one); PUT takes `{ disabledMcps }` (checked by `checkDisabledMcps`), written to `forge.json` or `general-sessions.json` (`GeneralSessions.setDisabledMcps`) and to a session not opened yet; 400 for another harness, 404 for an unknown session
- `GET /review-state/:project/:sessionDir` — Changes, the main pull request and every pull request of the branch (`prs`), GitHub link and close warnings (30 s cache, `?fresh=1`)
- `GET /editors`, `POST /open-in-editor` — Detected editors and opening a worktree (local mode only)
- `POST /terminal/kill` — Kill a session's PTY
- `POST /terminal/command` — Types a slash command on one line (`slashLine` in `pty-manager.ts`) into a live Claude Code session's terminal; 400 for another harness, 409 without a terminal
- `GET /subagents/:project/:sessionDir` — `{ main, agents }`: the main agent's latest tool and each subagent's type, task, state (working, permission, done), current tool, tool count, start and end, from its hooks
- `GET /subagents/:project/:sessionDir/:agentId` — One subagent's transcript: `{ prompt, steps, answer }`, read from the path its hooks gave (404 before it writes one)
- `GET /session-states` — `{ classifier, shadow, states }`: state, confidence, since and source per live PTY (`project::sessionDir`); never terminal text
- `POST /hook-events` — Claude Code's hooks report here; `X-Forge-Hook-Session` and `X-Forge-Hook-Token` (the session's own token, not `FORGE_AUTH_TOKEN`, which this one route does not need); keeps the event name, session id, source and notification type, 204

### Other
- `WS /ws/terminal/:project/:sessionDir` — Interactive terminal via WebSocket
- `GET|PUT /api/cw/mcp-defaults` — The MCP names a new Claude Code session loads (`{ names: string[] | null }`, null loads all, up to 64 names)
- `/api/skills` — `GET /` (every scope: global, each account, each project), `POST /copy`, `GET|PUT|DELETE /{global,account/:account,project/:project}/:name`, references, `POST /`, `GET /explore` (skills.sh), `POST /install`, `GET /plugins`, `GET /plugins/:id/skills/:name`, `POST /plugins/:id/update`, `POST /plugins/:id/uninstall` (user scope), `GET /plugins/find?q=` (plugin search: known catalogs, then GitHub), `POST /plugins/install` (account only; `source` adds a plugin list no account knows), `GET|POST /marketplaces`
- `/api/kioku` — `GET /status` (installed, version, brains with pages by kind, each CW project's chain, recent writes, running viewer; 5 min cache served stale while it refreshes, `?fresh=1` waits for a new one), `POST /pages` (`kioku page save`: `done`, `similar` with the pages, or `namespace`; 400 with kioku's message when it refuses), `POST /brains` (`kioku brain create`, on this machine only), `POST /areas` (`kioku namespace add`), `POST /link` (`kioku init` in a CW project's folder), `POST /publish` (`kioku brain publish` in a PTY; needs `understood: true`), `POST /remember` (types the note into a live Claude Code session's terminal with `PTYManager.typeLine`, 400 for another harness, 409 without a terminal), `POST /viewer` (starts or reuses `kioku web`, returns its address), `DELETE /viewer`, `GET /releases` (installed, stable and what to do with it, pre-releases newer than installed and stable, plugin major mismatches with their fix, `?fresh=1`), `POST /update/check` and `POST /update` (`{ version }`, kioku's answer: status, was, version, agents, finishError, command), `GET /labs` (`{ labs: null | [...] }`), `POST /labs/:name` (`{ enabled }`, answers the list read again)
- `/api/infra/envs` (local mode only) — `GET /` (each project's setup, template and database sizes, and every session environment), `POST /:project/detect`, `PUT /:project` (validated setup), `POST /:project/template`, `POST|DELETE /:project/sessions/:sessionDir` (DELETE needs `confirm: true`), `POST /:project/turn-on`, `POST /:project/start-postgres`; `GET /` also answers `overview`; `/api/cw/start` answers `env` (`{ db, redisIndex, vars }` or `{ error }`) and `/api/cw/done` `envError` when dropping fails
- `/api/infra` (local mode only) — `GET /status` (`{ runtime, socket, reachable, error?, warnBytes, report }`, 30 s cache, `?fresh=1`), `POST /stop` (`{ containers }`), `POST /remove` (`{ confirm: true, containers?, volumes?, images? }`, ids from the last reading only, 409 otherwise), `POST /prune-build-cache` (`{ confirm: true }`), `POST /use-context` (points the docker CLI at Infra's runtime), `GET|PUT /settings` (`{ protectedVolumes, warnBytes }`)
- `/api/phone` (local mode only; the Mac's console) — `GET /status` (`PhoneStatus`), `PUT /enabled {on}`, `PUT /keep-awake {on?, mode?: sessions|always, waitingHours?: 2|4|8|12|null, batteryWhileWorking?}`, `POST /serve`, `POST /pair-code` (`{ code, expiresAt, url, qrSvg }`, 409 when off), `PUT|DELETE /devices/:id`; for phones `GET /me` (`{ device, keepAwake }`), `GET /push/key`, `POST /push/subscribe|unsubscribe`
- Phone listener (Tailscale IP, main port + 1, no terminal WebSocket) — `GET /pair?code=` and `POST /pair {code}` set the device cookie; everything else needs it (or `Authorization: Bearer FORGE_AUTH_TOKEN`) and only `phoneAllowed` routes pass; `/api/cw/launch/:p/:s` (start a session headless), `/api/cw/screen/:p/:s` (last 120 rows, read only), `/api/cw/conversation/:p/:s?after=&limit=`, `POST /api/cw/reply/:p/:s {text}`, `POST /api/cw/permission/:p/:s {answer: allow|deny|allow-session}` (409 when the prompt is gone; `GET` also answers `menu` for any other menu), `POST /api/cw/choice/:p/:s {index, label}` (moves the selection with the arrows, reads the screen until it lands on that option, then Enter; 409 when the menu changed, for checkboxes and the typed option), `POST /api/cw/remote-control/:p/:s` (`{ url, account }`)
- `/api/voice` — `GET /status` (whisper-cli path, install command, model path and presence, download progress or error), `POST /model` (starts the model download in the background), `POST /transcribe?language=auto|<code>` (body: 16 kHz mono WAV, up to 10 MB; `{ text, language }`, 409 without whisper or the model)
- `/api/liveframe` — `GET /status` (agent account, lf installed, signed in, API base), `GET /frames`, `POST /frames` (`lf new`), `POST /pull`, `POST /frames/:project/:frame/push`
- `/api/modules` — `GET /` (every module's status: state, reason, view, actions with their effect, settings schema, last job/event error, last denial), `POST /rescan`, `POST|DELETE /dev`, `POST /install/preview` (`{ spec }` → manifest, permissions, pinned spec and a single-use token, 10 min), `POST /install` (`{ token }`, installs the pinned spec with `--ignore-scripts`, 409 without a valid token), `DELETE /:id` (only what is under `~/.forge/modules`; all three 403 in team mode), `GET /notifications`, and per module `GET|PUT /:id/settings` (v1: validated JSON, `400 { errors: [{ path, message }] }`; legacy: raw strings), `POST /:id/actions/:action[/prepare|/stream]` (`external` needs the token from prepare, else `409 confirmation_required`), `POST /:id/reload`, `GET /:id/status`, `POST /:id/notifications/seen`, `GET /:id/view.js`, `GET /:id/banner.js` and `PUT /:id/banner` (`{ enabled }`, answers the status; the task list renders every enabled `view.banner` through `components/ModuleBanners.tsx`, stored in `<dataDir>/module-banners.json`, on by default for bundled modules), and the module's own routes at `/:id/*`
- `/api/actions/:module/:action[/stream]`, `/api/action-logs`, `/api/projects`, `/api/registry/search`, `/api/filesystem/browse`, `/api/health` — Module system and Forge's own DB; an action's `params` (name → pattern) are checked by `action-params.ts` and reach the command only as `FORGE_PARAM_<NAME>` env vars. An action runs in the folder of `cwProject` (a CW project name, what the console sends) or of `projectId` (Forge's DB)

## MCP Reading

`cw-reader.ts getTools(project, account)` reads what Claude Code loads for a project under a CW account (`?account=` on `/tools` and `/mcps`, the project's account by default). The config dir is `~/.cw/accounts/<account>` (or its `claude/` subdir, like CW's `_harness_dir`); with no known account it is `~/.claude` and `~/.claude.json`, as Claude Code without CW. The first source to name an MCP wins, in Claude Code's order:
1. `local`: `<configDir>/.claude.json` → `projects.<path>.mcpServers` (and the legacy `settings.json` → `projects`)
2. `project`: `<repo>/.mcp.json` (nested or flat), `<repo>/.claude/settings.json` → `mcpServers` only
3. `account`: `<configDir>/.claude.json` → `mcpServers` (what `claude mcp add` writes), then `<configDir>/settings.json` → `mcpServers`
4. `cw`: `~/.cw/mcps/*.json`
5. Plugins: `<configDir>/plugins/installed_plugins.json`, enabled per `<configDir>/settings.json` → `enabledPlugins`, each with its `.mcp.json`

Default MCPs: `GET|PUT /api/cw/mcp-defaults` (`mcp-defaults.ts`, `<dataDir>/mcp-defaults.json`, `{ names: null }` loads all) is a list of MCP names; `config/mcps.ts` (`disabledFor`, `disabledMcpsFor`, modes `defaults | none | all`) turns off every MCP outside it, seeded in New Task's chips and applied by the start card and the voice start.

New Task shows the result before a Claude Code session starts (`components/ClaudeTools.tsx`), and so do the project banner and TaskDetail's context panel. A click on an MCP there starts the session without it: `/start` takes `disabledMcps` (tool prefixes `mcp__<server>`, a plugin's `mcp__plugin_<plugin>_<server>`, up to 64), kept on the session and in `forge.json` beside CW's `session.json` (read back by `getSession` and `getSpaces`, so a resume keeps it), and `buildLaunch` passes `--disallowedTools=<prefixes>` in `CW_CLAUDE_FLAGS` (on the command line for General). The server still starts; Claude gets none of its tools. TaskDetail's MCP chips switch one session's list afterwards (`PUT /session/:project/:sessionDir/mcps`, `hooks/useSessionMcps.ts`, `mcpChipState`/`needsRestart` in `config/mcps.ts`); Claude Code reads it only when it starts, so an open session rings the changed chips and offers Restart to apply (kill the PTY and reconnect: CW resumes a task's conversation, General passes `--resume`). `withHook` drops a `--disallowedTools=mcp__…` inherited from a parent Forge session.

claude.ai connectors (Linear, Gmail, etc.) are not in any local file: `/tools` asks claude.ai for them with the account's token (`claude-connectors.ts`). Their tool prefix is `mcp__claude_ai_<name>` (other characters as `_`), so `disabledMcps` turns them off the same way; the console draws them purple.

## Conventions

- TypeScript strict mode, no `any` unless interfacing with external libs
- ESM only (`"type": "module"` in all packages)
- Preact (not React) — use `preact/hooks`, `@preact/signals`
- UnoCSS utility classes plus inline `style` with the `theme.css` tokens (`var(--card)`, `var(--ink-2)`…) — no CSS modules, no styled-components
- Motion uses `var(--ease)`; tints are `color-mix(in srgb, var(<token>) 18%, transparent)` (`soft()` in `config/types.ts`)
- Vitest for all tests
- Each module is independent — no cross-module imports
- UI components go in `@forge-dev/ui`, not in individual modules
- Shared console config in `config/types.ts` — never duplicate TYPE_STYLES
- Commit messages: `feat(scope):`, `fix(scope):`, `refactor:`, `test:`, `docs:`
- Update `CHANGELOG.md` (Unreleased) for user-visible changes

## Do NOT

- Do not import between modules (mod-qa cannot import from mod-dev)
- Do not use React — this is Preact
- Do not add runtime CSS libraries — UnoCSS handles everything at build time
- Do not duplicate type configs — use `config/types.ts`
- Do not concatenate shell args as strings — use spawn with args array
- Do not skip tests
- Do not store secrets in config files
- Do not break the `npx orky-cw` zero-config experience
- Do not open local mode to other origins or hosts — routes go through `origin-guard.ts`; remote access is `FORGE_HOST` plus `FORGE_AUTH_TOKEN`, and every new route or WebSocket must sit behind the token

## Related Projects

- **CW (Coding Workspace)** — The CLI tool Forge wraps. Source at `/Users/joselito/workspace/personal/cw/`. Bash script (~6200 lines) plus one driver per harness in `lib/harnesses/`. `install.sh` copies it into `~/.cw`, so re-run it after changing CW. Forge spawns CW commands like `cw work`, `cw review`, `cw launch` via PTY.
