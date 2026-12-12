# Orky on the phone — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Attend Orky's sessions from the phone over Tailscale: keep the Mac awake while there is work, pair phones with revocable device tokens behind an allowlist, and give them a phone layout (needs-you list, conversation, new task, tools, Open in Claude, push).

**Architecture:** Core gains a state-change hook on `StateTracker`, a `KeepAwake` service (`caffeinate -s -w`), and a `PhoneAccess` service that owns pairing, devices, a second HTTP listener on the Tailscale address and the `tailscale serve` entry. The second listener runs a gateway that authenticates the device, applies the allowlist, and forwards the request to the main Hono app as a loopback request with no Origin. The console gets a second Vite entry (`phone.html`) with its own Preact shell reusing the console's stores and start/voice logic.

**Tech Stack:** TypeScript strict, Hono + `@hono/node-server`, node-pty, `@xterm/headless`, Preact + signals + UnoCSS, Vitest. New deps: `qrcode` (QR SVG) and `web-push` (push) in `@forge-dev/core`.

**Spec:** `docs/superpowers/specs/2026-12-11-phone-access-design.md`. Prototype: `docs/design/visions/phone/mobile-v2.html`.

## Global Constraints

- Off by default; everything is local mode only (`localOnly` true); team mode never mounts any of it.
- Keep-awake: only on power; working sessions count until 20 minutes after they stop working; `waiting`/`permission` count for at most 2 hours after their `since`. Never prevent display sleep. Never `pmset disablesleep`.
- Remote listener: bound to `tailscale ip -4` (or `FORGE_PHONE_HOST` for local testing), port = main port + 1 unless set in `phone.json`. Every request needs a device token (cookie `forge_device`) or `Authorization: Bearer <FORGE_AUTH_TOKEN>`; trust is decided by which listener accepted the socket, never by headers. No terminal WebSocket on it.
- Pairing code: single use, 5 minutes, 6 digits, 5 wrong tries end it. Device token: 32 random bytes, stored only as SHA-256 hash in `<dataDir>/devices.json`. Cookie: HttpOnly, Secure (when the request came over HTTPS), SameSite=Strict, Max-Age 90 days.
- `FORGE_AUTH_TOKEN` is never rendered as a QR.
- Push payload: session label and state only. VAPID keys in `<dataDir>/push.json` with mode 0600.
- Conversation: tool calls as `{ tool, target }` from `toolTarget` (subagents.ts); never tool output or thinking.
- UI copy in English (the console's language); docs in English; no real client data in fixtures or mockups (public repo).
- Conventions from CLAUDE.md: Preact not React, `theme.css` tokens, `config/types.ts` for type styles, spawn with args arrays, Vitest, CHANGELOG Unreleased.

## Review Focus

1. **The Mac sleeps or Orky restarts while the phone is open** — every phone request failure shows "Orky is not reachable — the Mac may be asleep" with a Retry, never a blank screen or a stuck spinner. (Task 10)
2. **A permission answered on the Mac before the phone taps Allow** — the server re-reads the screen, finds no prompt, answers 409, and the phone refreshes the card instead of typing `1` into a prompt that is gone. (Task 14)
3. **A revoked device or an expired cookie** — any 401 on the phone drops to the pairing screen; the 6-digit field works from inside the installed web app. (Tasks 4, 9)
4. **A session with no live terminal** (Mac console never opened it, or Orky restarted) — the conversation still shows if a transcript is known; Reply and permission buttons are replaced by "Resume" that launches it headless; with no transcript known, the conversation says so. (Tasks 11, 13, 16)
5. **A request that looks local but is proxied** (`X-Forwarded-For`, `Forwarded`, `X-Forwarded-Host` on the loopback listener) — answered 403 without a token, for HTTP and the terminal WebSocket. (Task 3)

---

## Phase 1 — Keep awake

### Task 1: State changes, screen reads and permission detail in `StateTracker`

**Files:**
- Modify: `packages/core/src/session-state.ts`
- Modify: `packages/core/src/server.ts` (`HOOK_HEAD_FIELDS` unchanged; `parseHookEvent` already fills `toolName`/`toolTarget`)
- Test: `packages/core/src/session-state.test.ts`

**Interfaces:**
- Produces:
  - `StateTrackerOptions.onChange?: (key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined) => void`, called from `apply` only when `state` or `since` changed, and from `exit`.
  - `SessionStateEntry.permission?: { tool: string; target?: string }` — set when a `PermissionRequest` hook event (or `Notification` with `permission_prompt`) applies, cleared when the state leaves `permission`.
  - `StateTracker.readScreen(key: string): Promise<string | null>` — the tracked `TerminalScreen.read()`, null for an unknown key.
  - `StateTracker.keys(): string[]` — live keys.

- [ ] **Step 1: Write the failing tests** in `session-state.test.ts`:
  - `calls onChange once per state change with the previous entry` — track `p::s`, hookEvent `UserPromptSubmit` then `PermissionRequest` with `toolName: 'Bash', toolTarget: 'pnpm test'`; expect two calls, the second with `entry.state === 'permission'`, `entry.permission` equal to `{ tool: 'Bash', target: 'pnpm test' }`, `prev.state === 'working'`.
  - `clears permission detail when the state moves on` — after the above, hookEvent `PostToolUse`; `get('p::s').permission` is `undefined`.
  - `readScreen returns what the terminal shows` — output `'hello\r\n'`, `await readScreen('p::s')` contains `hello`; `readScreen('nope')` is `null`.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/session-state.test.ts` — expect the three to FAIL.
- [ ] **Step 3: Implement** in `session-state.ts`: pass the event into `apply` so `hookEvent` can set `permission` from `event.toolName`/`event.toolTarget`; snapshot/get keep returning copies (permission included).
- [ ] **Step 4: Run** the same command — PASS, and the whole file still passes.
- [ ] **Step 5: Commit** `feat(core): state change listener, screen reads and permission detail`

### Task 2: `KeepAwake`

**Files:**
- Create: `packages/core/src/keep-awake.ts`
- Create: `packages/core/src/phone-settings.ts`
- Modify: `packages/core/src/server.ts`
- Test: `packages/core/src/keep-awake.test.ts`, `packages/core/src/phone-settings.test.ts`

**Interfaces:**
- Consumes: `StateTracker.onChange`, `StateTracker.snapshot()` (Task 1).
- Produces:
  - `phone-settings.ts`: `interface PhoneSettings { enabled: boolean; keepAwake: boolean; port: number | null; serveOwned: boolean }`, `readPhoneSettings(file: string): PhoneSettings` (defaults all off/null), `writePhoneSettings(file: string, s: PhoneSettings): void` (0600). File: `<dataDir>/phone.json`.
  - `keep-awake.ts`:
    - `WORKING_GRACE_MS = 20 * 60_000`, `WAITING_CAP_MS = 2 * 60 * 60_000`
    - `awakeReason(states: Record<string, SessionStateEntry>, lastWorking: Record<string, number>, now: number): { until: number; key: string } | null` — pure: the latest "keep until" over all sessions (working now → `now + WORKING_GRACE_MS`; was working at `t` → `t + WORKING_GRACE_MS`; waiting/permission → `since + WAITING_CAP_MS`), null when every candidate is ≤ now.
    - `class KeepAwake { constructor(o: { states: StateTracker; spawn?: typeof spawn; onBattery?: () => Promise<boolean>; now?: () => number }); setEnabled(on: boolean): void; status(): Promise<{ enabled: boolean; onPower: boolean | null; holding: boolean; until: number | null; reason: string | null }>; dispose(): void }`
    - Holding = a child `caffeinate -s -w <process.pid>` (spawn with args array); released by killing it. Re-evaluated on every `onChange` and every 60 s; a timer releases at `until`.
    - `onBattery` default reads `pmset -g ps` and checks for `'Battery Power'`.

- [ ] **Step 1: Write the failing tests** (`keep-awake.test.ts`):
  - `awakeReason keeps the Mac up 20 minutes after work stops` — working state ended at `t0`: reason until `t0 + 20 min`; at `t0 + 21 min` → null.
  - `awakeReason caps a waiting session at 2 hours` — waiting since `t0`: until `t0 + 2 h`; at `t0 + 2 h + 1` → null.
  - `holds caffeinate while there is a reason and releases it after` — fake `spawn` records calls; enable, emit a `working` change → one spawn with `['caffeinate', ['-s', '-w', String(process.pid)]]`; a second change does not spawn again; advance fake time past the reason → the child's `kill` was called.
  - `never holds when disabled` — no spawn.
  - `phone-settings.test.ts`: `reads defaults when the file is missing` and `round-trips and writes mode 0600`.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/keep-awake.test.ts src/phone-settings.test.ts` — FAIL.
- [ ] **Step 3: Implement** both files. Wire in `server.ts`: in local mode create `KeepAwake` with `states`; `setEnabled(readPhoneSettings(...).keepAwake)`; dispose in `close`. The `StateTracker` gets `onChange` through a small fan-out (`const stateListeners = new Set<...>()`) so Task 18 can add push.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(core): keep the Mac awake while sessions need it, on power only`

## Phase 2 — Access

### Task 3: Proxied requests never ride the loopback trust

**Files:**
- Modify: `packages/core/src/origin-guard.ts`, `packages/core/src/pty-routes.ts`
- Test: `packages/core/src/origin-guard.test.ts`, `packages/core/src/pty-routes.test.ts`

**Interfaces:**
- Produces: `isLocalRequest(host, origin, forwarded?: boolean): boolean` — false when `forwarded` is true. `hasForwardedHeaders(get: (name: string) => string | undefined): boolean` checks `x-forwarded-for`, `forwarded`, `x-forwarded-host`.

- [ ] **Step 1: Failing tests:** `refuses a loopback request that carries X-Forwarded-For` (localOriginGuard → 403), same for `Forwarded` and `X-Forwarded-Host`; `refuses a terminal upgrade with X-Forwarded-For` (socket destroyed).
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/origin-guard.test.ts src/pty-routes.test.ts` — FAIL.
- [ ] **Step 3: Implement** in `localOriginGuard` and the upgrade handler.
- [ ] **Step 4: Run** — PASS. Also `pnpm --filter @forge-dev/core test` (the Vite dev proxy sends no forwarded headers with `changeOrigin`; if any existing test fails, stop and report).
- [ ] **Step 5: Commit** `fix(core): a proxied request does not count as local`

### Task 4: Pairing codes and devices

**Files:**
- Create: `packages/core/src/phone-devices.ts`
- Test: `packages/core/src/phone-devices.test.ts`

**Interfaces:**
- Produces:
  - `interface PhoneDevice { id: string; name: string; createdAt: number; lastSeen: number }`
  - `class PhoneDevices { constructor(o: { file: string; now?: () => number }); newCode(): { code: string; expiresAt: number }; redeem(code: string, name: string): { token: string; device: PhoneDevice } | { error: 'invalid' | 'expired' | 'locked' }; verify(token: string | undefined): PhoneDevice | null; list(): PhoneDevice[]; rename(id: string, name: string): boolean; revoke(id: string): boolean; endCodes(): void }`
  - `DEVICE_COOKIE = 'forge_device'`, `deviceCookie(token: string, secure: boolean): string`, `deviceTokenFrom(cookieHeader: string | undefined): string | undefined`
  - `deviceName(userAgent: string | undefined): string` — "iPhone", "iPad", "Android phone", else "Phone".
- One live code at a time; `newCode` replaces the previous one. `verify` updates `lastSeen` at most once a minute (persisted). Hash comparison with `timingSafeEqual` over SHA-256 digests, as `auth.ts` does.

- [ ] **Step 1: Failing tests:** `a code pairs once` (second redeem → `invalid`); `a code expires after 5 minutes`; `five wrong tries end the code` (6th with the right code → `locked`); `the token verifies and is stored only as a hash` (file content does not include the token); `revoke ends the device` (`verify` → null); `deviceName reads the user agent`.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/phone-devices.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(core): phone pairing codes and revocable device tokens`

### Task 5: Tailscale helper

**Files:**
- Create: `packages/core/src/tailscale.ts`
- Test: `packages/core/src/tailscale.test.ts`

**Interfaces:**
- Consumes: `Runner` from `task-review.ts` (injected).
- Produces:
  - `tailscaleBin(exists?: (p: string) => boolean): string` — `tailscale` on PATH, else `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
  - `readTailscale(run: Runner): Promise<{ installed: boolean; ip: string | null; dnsName: string | null; error?: string }>` — `tailscale ip -4` and `tailscale status --json` (`Self.DNSName` without the trailing dot).
  - `serveTarget(ip: string, port: number): string` → `http://<ip>:<port>`
  - `readServe(run: Runner): Promise<{ https443: string | null }>` — the proxy target of `:443` from `tailscale serve status --json` (null when none).
  - `startServe(run: Runner, target: string): Promise<{ ok: boolean; error?: string }>` — `serve --bg --https=443 <target>`; `stopServe(run: Runner): Promise<{ ok: boolean; error?: string }>` — `serve --https=443 off`.
  - `serveCommand(target: string): string` — the line shown to the user.
- [ ] **Step 1: Failing tests** with a fake runner and canned JSON (made-up tailnet names): reads IP and DNS name; reports not installed on ENOENT; reads the 443 target; builds the exact args arrays for start and stop.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/tailscale.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Capture one real `tailscale serve status --json` shape from Tailscale's docs into the test (no real hostnames).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(core): read and drive tailscale serve`

### Task 6: Allowlist and gateway

**Files:**
- Create: `packages/core/src/phone-gateway.ts`
- Test: `packages/core/src/phone-gateway.test.ts`

**Interfaces:**
- Consumes: `PhoneDevices` (Task 4), `isAuthorized` (`auth.ts`).
- Produces:
  - `phoneAllowed(method: string, path: string): boolean` — exact allowlist (regexes), from the spec:
    - GET: `/api/health`, `/api/cw/spaces`, `/api/cw/projects`, `/api/cw/accounts`, `/api/cw/session/:p/:s`, `/api/cw/session-states`, `/api/cw/review-state/:p/:s`, `/api/cw/tools`, `/api/cw/mcps`, `/api/cw/mcp-defaults`, `/api/cw/harnesses`, `/api/cw/agents`, `/api/cw/models`, `/api/cw/usage`, `/api/cw/session/:p/:s/mcps`, `/api/cw/conversation/:p/:s`, `/api/cw/screen/:p/:s`, `/api/voice/status`, `/api/phone/me`, `/api/phone/push/key`
    - POST: `/api/cw/start`, `/api/cw/launch/:p/:s`, `/api/cw/reply/:p/:s`, `/api/cw/permission/:p/:s`, `/api/cw/remote-control/:p/:s`, `/api/cw/terminal/kill`, `/api/voice/transcribe`, `/api/phone/push/subscribe`, `/api/phone/push/unsubscribe`
    - PUT: `/api/cw/session/:p/:s/mcps`
    - Static: GET of `/phone`, `/phone/*`, `/phone.html`, `/assets/*`, `/shared/*`, `/favicon.svg`, `/phone.webmanifest`, `/phone-sw.js`, `/orky-180.png`, and `/pair` (GET form and POST).
  - `createPhoneGateway(o: { devices: PhoneDevices; authToken?: string; mainPort: number; forward: (req: Request) => Response | Promise<Response> }): (req: Request) => Promise<Response>`
    - `GET /` → 302 `/phone`.
    - `/pair`: GET with `?code=` redeems and sets the cookie then 302 `/phone`; POST `{ code }` (JSON) redeems for the installed app and answers `{ ok: true }` with the cookie, or 400 `{ error }`.
    - Otherwise: authenticated by `forge_device` cookie or bearer `FORGE_AUTH_TOKEN`; 401 JSON when not; 404 when `!phoneAllowed`. Static files (non-`/api`) do not need auth, so the pairing screen loads; every `/api` path does.
    - Unsafe methods require `Origin` absent or equal to the request's own origin (CSRF).
    - Forward: a new `Request` to `http://127.0.0.1:<mainPort><path+query>` with the same method and body, headers copied except `origin`, `host`, `cookie`, `authorization`, `forwarded`, `x-forwarded-*`; adds `x-forge-device: <device id>` (empty for the bearer) for routes that need it (push).
    - The secure flag of the cookie: `x-forwarded-proto: https` from `tailscale serve`, or the request URL's protocol.

- [ ] **Step 1: Failing tests** (`forward` is a stub that records the request):
  - `answers 401 to an API call without a device` ; `answers 404 to a route outside the allowlist` (e.g. `POST /api/infra/remove`, `GET /api/modules`, `POST /api/phone/pair-code`, `GET /api/kioku/status`) even with a valid device;
  - `forwards an allowed call as a loopback request without origin or cookies` (recorded URL host `127.0.0.1:<port>`, no `origin`/`cookie` headers, `x-forge-device` set);
  - `pairs with a code from the QR and sets a 90-day HttpOnly SameSite=Strict cookie` ; `pairs from the installed app with six digits` ;
  - `refuses an unsafe call from another origin` (403);
  - `redirects / to /phone`;
  - `serves the phone shell without a device` (GET `/phone` forwarded with no auth).
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/phone-gateway.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(core): phone gateway with device auth and an allowlist`

### Task 7: `PhoneAccess` service, management routes and the second listener

**Files:**
- Create: `packages/core/src/phone-access.ts`, `packages/core/src/phone-routes.ts`
- Modify: `packages/core/src/server.ts`, `packages/core/src/start.ts`, `packages/core/src/index.ts` (exports), `packages/core/package.json` (`qrcode`, `@types/qrcode`)
- Test: `packages/core/src/phone-access.test.ts`, `packages/core/src/phone-routes.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 4, 5, 6.
- Produces:
  - `class PhoneAccess { constructor(o: { dataDir: string; run: Runner; keepAwake: KeepAwake; devices: PhoneDevices; listen: (host: string, port: number) => Promise<{ close: () => void }>; hostOverride?: string }); status(): Promise<PhoneStatus>; setEnabled(on: boolean): Promise<PhoneStatus>; setKeepAwake(on: boolean): PhoneStatus-like; setupServe(): Promise<PhoneStatus>; pairCode(): Promise<{ code: string; expiresAt: number; url: string | null; qrSvg: string | null }>; dispose(): void }`
  - `interface PhoneStatus { enabled: boolean; listening: { host: string; port: number } | null; tailscale: { installed: boolean; ip: string | null; dnsName: string | null }; serve: { configured: boolean; owned: boolean; command: string | null }; phoneUrl: string | null; keepAwake: Awaited<ReturnType<KeepAwake['status']>>; devices: PhoneDevice[]; error?: string }`
  - `phoneUrl` = `https://<dnsName>` when serve points at our listener, else `http://<ip>:<port>`.
  - `setEnabled(false)`: closes the listener, `devices.endCodes()`, and `stopServe` only when `serveOwned` (then `serveOwned=false`). Devices are kept.
  - `setupServe()`: `startServe(serveTarget(ip, port))`, then `serveOwned=true`.
  - `phoneRoutes(access: PhoneAccess, devices: PhoneDevices)` mounted at `/api/phone` on the main app (local only; the gateway's allowlist keeps the management ones off the phone): `GET /status`, `PUT /enabled {on}`, `PUT /keep-awake {on}`, `POST /serve`, `POST /pair-code`, `PUT /devices/:id {name}`, `DELETE /devices/:id`; plus phone-facing `GET /me` (device from `x-forge-device`) — push routes come in Task 18.
  - `startForge` (start.ts) passes a `listen(host, port)` that serves `createPhoneGateway(...)` with `@hono/node-server` (`serve({ fetch, port, hostname })`) and no terminal WebSocket; on startup, if `phone.json` has `enabled`, `setEnabled(true)` runs after the main listener is up. `FORGE_PHONE_HOST` overrides the Tailscale IP (local testing).

- [ ] **Step 1: Failing tests:**
  - `phone-access.test.ts` (fake runner, fake listen): `turning on listens on the Tailscale IP at port + 1`; `refuses to turn on without a Tailscale IP` (status.error set, nothing listening); `turning off closes the listener and removes only a serve entry it made`; `pairCode returns a URL on the ts.net name and an SVG QR when serve is set up`.
  - `phone-routes.test.ts`: `PUT /enabled` round-trips; `DELETE /devices/:id` revokes.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/phone-access.test.ts src/phone-routes.test.ts` — FAIL.
- [ ] **Step 3: Implement**, add deps with `pnpm --filter @forge-dev/core add qrcode && pnpm --filter @forge-dev/core add -D @types/qrcode`.
- [ ] **Step 4: Run** — PASS; then `pnpm --filter @forge-dev/core test`.
- [ ] **Step 5: Manual check:** `pnpm build`, run `FORGE_PHONE_HOST=127.0.0.2 FORGE_PORT=3100 FORGE_NO_OPEN=1 node packages/platform/dist/index.js` (on macOS `sudo ifconfig lo0 alias 127.0.0.2` may be needed; otherwise use the Mac's LAN IP), `curl -X PUT localhost:3100/api/phone/enabled -d '{"on":true}' -H 'content-type: application/json'`, then `curl -i http://127.0.0.2:3101/api/cw/spaces` → 401; get a code with `POST /api/phone/pair-code`, `curl -i -c jar 'http://127.0.0.2:3101/pair?code=<code>'`, `curl -b jar http://127.0.0.2:3101/api/cw/spaces` → 200, `curl -b jar http://127.0.0.2:3101/api/modules` → 404.
- [ ] **Step 6: Commit** `feat(core): phone access listener, serve setup and pairing routes`

### Task 8: The Phone page on the Mac

**Files:**
- Create: `packages/console/src/pages/Phone.tsx`, `packages/console/src/config/phone-access.ts`
- Modify: `packages/console/src/components/Sidebar.tsx` (NAV entry `phone`, label "Phone"), `packages/console/src/app.tsx` (view `phone`)
- Test: `packages/console/src/config/phone-access.test.ts`

**Interfaces:**
- Consumes: `/api/phone/*` (Task 7), `PhoneStatus`.
- Produces: `phoneSteps(status: PhoneStatus): Array<{ id: 'tailscale' | 'listener' | 'serve' | 'pair'; done: boolean; text: string; command?: string }>` and `awakeLine(k: PhoneStatus['keepAwake'], now: number): string` (copy: `"on power · awake while 3 run"`, `"awake 1 h 20 m more for <label>"`, `"on battery · will sleep"`, `"off"`).
- Page: one headline, the steps in order (install Tailscale with its link; turn on Phone access; set up HTTPS with the shown command and a "Do it" button; Pair a phone → QR SVG + the 6 digits + countdown), the keep-awake switch with `awakeLine` and the lid note ("A closed lid still sleeps the Mac unless an external display is connected."), the devices list (name editable, last seen, Revoke), and a note recommending Tailscale device approval and an ACL. Uses `Command.tsx` for command chips and `theme.css` tokens.

- [ ] **Step 1: Failing tests** for `phoneSteps` (each state of the status) and `awakeLine`.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/console exec vitest run src/config/phone-access.test.ts` — FAIL.
- [ ] **Step 3: Implement** the config and the page.
- [ ] **Step 4: Run** — PASS; `pnpm --filter @forge-dev/console build`.
- [ ] **Step 5: Commit** `feat(console): Phone page to turn on access, pair and keep awake`

## Phase 3 — Phone layout

### Task 9: Phone entry, installability and pairing screen

**Files:**
- Create: `packages/console/phone.html`, `packages/console/src/phone/main.tsx`, `packages/console/src/phone/PhoneApp.tsx`, `packages/console/src/phone/Pairing.tsx`, `packages/console/src/phone/phone.css`, `packages/console/public/phone.webmanifest`, `packages/console/public/phone-sw.js`, `packages/console/public/orky-180.png`
- Modify: `packages/console/vite.config.ts` (`build.rollupOptions.input: { main: 'index.html', phone: 'phone.html' }`; the import-map plugin applies to both), `packages/core/src/start.ts` (SPA fallback: paths `/phone` and `/phone/*` get `phone.html`), `packages/desktop/scripts/pack.mjs` and `packages/platform/scripts/pack.mjs` only if they copy files by name (check; they copy `dist/` whole)
- Test: `packages/console/src/phone/phoneApi.test.ts`

**Interfaces:**
- Produces:
  - `phone/phoneApi.ts`: `phoneFetch<T>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; kind: 'unpaired' | 'unreachable' | 'refused'; status?: number; error?: string }>` — 401 → `unpaired` (sets `paired` signal false), network error or 502/503/504 → `unreachable`, other non-2xx → `refused` with the server's `error`.
  - `paired = signal<boolean | null>(null)`, `reachable = signal<boolean>(true)`.
  - `PhoneApp` routes by `location.pathname`: `/phone` list, `/phone/s/<project>/<sessionDir>` conversation (encoded segments); history API, back button works.
- `phone.webmanifest`: name "Orky", `start_url` `/phone`, `display` `standalone`, background `#0B0D22`, icons `/favicon.svg` and `/orky-180.png`. `phone.html` links it plus `apple-touch-icon` and `apple-mobile-web-app-capable`. Service worker registered at `/phone-sw.js` with scope `/phone` (push handlers come in Task 18; now only `install`/`activate`).
- `orky-180.png`: render `public/favicon.svg` at 180×180 on `#0B0D22` (e.g. `qlmanage -t -s 180` or a one-off script) and commit the PNG.
- `Pairing`: shown when `paired` is false: title "Pair this phone", six digit inputs, POST `/pair` `{ code }`, on ok reload. Text: "On the Mac, open Orky › Phone › Pair a phone."

- [ ] **Step 1: Failing tests** for `phoneFetch`: 401 → `unpaired` and `paired.value === false`; `TypeError` → `unreachable`; 409 with `{ error }` → `refused` with that error; 200 → data.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/console exec vitest run src/phone/phoneApi.test.ts` — FAIL.
- [ ] **Step 3: Implement**; `pnpm --filter @forge-dev/console build` produces `dist/phone.html`; `node packages/console/scripts/check-shared.mjs` passes.
- [ ] **Step 4: Run** tests — PASS.
- [ ] **Step 5: Commit** `feat(console): phone entry, web app manifest and pairing screen`

### Task 10: Phone list logic and the Needs you list

**Files:**
- Create: `packages/console/src/phone/config.ts`, `packages/console/src/phone/NeedsList.tsx`, `packages/console/src/phone/Unreachable.tsx`
- Modify: `packages/console/src/phone/PhoneApp.tsx`
- Test: `packages/console/src/phone/config.test.ts`

**Interfaces:**
- Consumes: `laneSessions`, `stateCounts`, `formatWait` (`config/lane.ts`), `sessionKey`, `sessionLabel`, `needsYou`, `TYPE_STYLES` (`config/types.ts`), `SessionStateEntry.permission` (Task 1), `/api/phone/me` (keep-awake status for the header).
- Produces:
  - `phoneSections(spaces: CWSession[], states: Record<string, SessionStateEntry>, now: number): { needs: PhoneCard[]; working: PhoneCard[]; idleToday: PhoneCard[] }` — needs = `laneSessions` order; working = state `working`; idleToday = the rest opened today (local day), newest first, at most 10.
  - `interface PhoneCard { key: string; session: CWSession; label: string; state: SessionState | null; waitMs: number | null; ask: string | null; action: 'permission' | 'reply' | 'open' | 'resume'; live: boolean }` — `ask` for a permission: `"<tool>: <target>"`; for waiting: filled later from the conversation's last agent message (Task 16), null here; `action` resume when the session has no live state entry.
  - `Unreachable` banner: "Orky is not reachable — the Mac may be asleep." with Retry; shown whenever `reachable` is false.
- `NeedsList` as the prototype's list screen: header (Orky, awake line from `/api/phone/me`, LED need/working counts), sections, cards with Allow/Deny (Task 14 wires them; disabled until then), Reply opens the conversation, dock with "New task…" and the microphone (Task 11). Polls `/api/cw/spaces` every 10 s and `/api/cw/session-states` every 2 s while visible.
- [ ] **Step 1: Failing tests:** sections order; permission card `ask` is `"Bash: pnpm test"`; a session without a state is `resume`; idle today excludes yesterday's sessions; cap of 10.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/console exec vitest run src/phone/config.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(console): phone needs-you list`

### Task 11: New task sheet and headless launch

**Files:**
- Create: `packages/console/src/phone/NewTaskSheet.tsx`
- Modify: `packages/core/src/cw-routes.ts` or `server.ts` (where `ptyManager` is in scope: `server.ts`) for `POST /api/cw/launch/:project/:sessionDir`
- Test: `packages/core/src/phone-launch.test.ts` (server-level with `createForgeServer` as other server tests do), `packages/console/src/phone/config.test.ts` (new cases)

**Interfaces:**
- Consumes: `quickStart` (`config/quickStart.ts`), `parseVoiceCommand`, `missingFor` (`config/voiceCommand.ts`), `useDictation`, `transcribe` (`config/voice.ts`), `launchHeadless` (`cw-start.ts`).
- Produces:
  - `POST /api/cw/launch/:project/:sessionDir` → `launchHeadless(...)`; `{ ok: true }`, 404 unknown session, 200 when already live.
  - `phoneStartFrom(cmd: VoiceCommand, projects: ProjectMap): QuickStart | { finishOnMac: string }` in `phone/config.ts` — `finishOnMac` with the reason when `missingFor(cmd)` is not empty.
- Sheet: segmented "Say it" / "Type it". Say it: tap to record, tap to stop, transcribe, show the parsed facts (type, project, account, agent), start after 3 s unless Cancel; Edit switches to Type it prefilled. Type it: type chips (`QUICK_TYPES`), project chips (`/api/cw/projects`), textarea, Start. After `quickStart` returns `started` with a session, call `/api/cw/launch/...` so it runs without the Mac's console; `drawer` → toast "Finish this one on the Mac" with the reason.
- [ ] **Step 1: Failing tests:** `launch starts a known session headless and is idempotent` (stub PTY manager as existing server tests do, or `cw-start` level test with a fake manager); `phoneStartFrom` sends a command without a project to `finishOnMac`.
- [ ] **Step 2: Run** the two test files — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: start tasks from the phone by voice or by typing`

### Task 12: Read-only screen

**Files:**
- Modify: `packages/core/src/server.ts` (`GET /api/cw/screen/:project/:sessionDir`)
- Create: `packages/console/src/phone/ScreenView.tsx`
- Test: `packages/core/src/server.test.ts` (or the existing server-level test file that covers `/api/cw/session-states`)

**Interfaces:**
- Consumes: `StateTracker.readScreen` (Task 1).
- Produces: `GET /api/cw/screen/:p/:s` → `{ screen: string }` (last 120 rows), 404 without a live terminal. Allowed for phones (Task 6 list).
- `ScreenView`: monospace, horizontally scrollable, refresh every 2 s while open, "Read only" label.
- [ ] **Step 1: Failing test:** after `states.track` + `output`, the route returns the text; unknown → 404.
- [ ] **Step 2–4:** run, implement, pass (`pnpm --filter @forge-dev/core exec vitest run <file>`).
- [ ] **Step 5: Commit** `feat: read-only terminal screen for the phone`

## Phase 4 — Conversation

### Task 13: Conversation from the transcript

**Files:**
- Create: `packages/core/src/conversation.ts`
- Modify: `packages/core/src/subagents.ts` (`SubagentTracker.sessionTranscript(key): string | null` — the main session's `transcriptPath` when it ends with `.jsonl`), `packages/core/src/server.ts` (route)
- Test: `packages/core/src/conversation.test.ts` with a made-up fixture `packages/core/src/__fixtures__/transcripts/session.jsonl`

**Interfaces:**
- Produces:
  - `interface ConversationItem { id: string; role: 'user' | 'agent' | 'tool'; text?: string; tool?: string; target?: string; at: number | null }`
  - `readConversation(path: string, opts?: { after?: string; limit?: number }): Promise<{ items: ConversationItem[]; cursor: string } | null>` — reads at most the last 4 MiB of the file; user text messages (skipping tool_result-only user entries and system/meta entries), assistant text blocks, assistant `tool_use` blocks as `tool` items with `toolTarget`; `id` = the entry's `uuid` plus block index; `limit` default 200 (newest); `after` returns only items after that id; `cursor` = last item id.
  - `GET /api/cw/conversation/:p/:s?after=` → that result, 404 `{ error: 'No conversation known for this session yet' }`.
  - `lastAgentText(items): string | null` exported for the card's `ask`.
- [ ] **Step 1: Failing tests:** reads user and agent text and tool pointers in order; skips tool results and thinking; `after` returns only newer; a file over 4 MiB still returns its tail; a missing file → null.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/conversation.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(core): a session's conversation from its Claude Code transcript`

### Task 14: Reply and permission answers

**Files:**
- Create: `packages/core/src/permission-prompt.ts`
- Modify: `packages/core/src/server.ts` (routes)
- Test: `packages/core/src/permission-prompt.test.ts` (uses `__fixtures__/terminal/claude/permission.ansi` through `TerminalScreen`), route tests in the server test file

**Interfaces:**
- Produces:
  - `interface PromptOption { key: string; label: string }`
  - `parsePermissionPrompt(screen: string): { question: string; options: PromptOption[] } | null` — finds the last "Do you want to …?" line and the numbered options under it (`/^\s*[❯›>]?\s*(\d)\.\s+(.+)$/`), joining wrapped option lines.
  - `optionFor(answer: 'allow' | 'deny' | 'allow-session', options: PromptOption[]): PromptOption | null` — allow = label exactly `Yes`; allow-session = label starting `Yes, and`; deny = label starting `No`.
  - `POST /api/cw/permission/:p/:s` `{ answer }` → only when the state is `permission`, the session is Claude Code and has a PTY; re-reads the screen, parses, writes the option's digit only (no Enter); 409 `{ error: 'The prompt is gone' }` when the screen shows no prompt; answers `{ ok: true, option }`.
  - `POST /api/cw/reply/:p/:s` `{ text }` (1–4000 chars, one or more lines; newlines sent as typed) → `typeLine`; 409 without a terminal or while `permission`; 400 for another harness.
  - The permission card's "Allow … for this session" label = that option's label.
- [ ] **Step 1: Failing tests:** the fixture parses to `Yes` / `Yes, and always allow access to …` / `No`; `optionFor` picks `1`, `2`, `3`; the route writes `1` for allow (fake PTY records writes); the route answers 409 when the screen has no prompt; reply 409 while in permission.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/permission-prompt.test.ts` and the server test — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(core): answer a permission and reply to a session from the phone`

### Task 15: Open in Claude (Remote Control)

**Files:**
- Create: `packages/core/src/remote-control.ts`, `packages/core/src/__fixtures__/terminal/claude/remote-control.ansi`
- Modify: `packages/core/src/server.ts` (route)
- Test: `packages/core/src/remote-control.test.ts`

**Interfaces:**
- Produces:
  - `findRemoteControlUrl(screen: string): string | null` — the last `https://claude.ai/code/...` URL on screen (pattern pinned by the fixture).
  - `POST /api/cw/remote-control/:p/:s` → reuse a URL already on screen; else type `/remote-control` with `typeLine`, poll `readScreen` every 500 ms for 15 s; `{ url, account }` (account = the session's CW account), 409 without a terminal, 400 for another harness, 504 `{ error: 'Claude Code did not show a Remote Control link' }`.
- [ ] **Step 1: Capture the fixture:** in a throwaway folder start a real Claude Code session in a PTY (a short node-pty script under the scratchpad that runs `claude`, waits for the prompt, types `/remote-control`, waits 10 s and writes the raw output), save it to the fixture path, then replace the session id in the URL with zeros and any personal path with `/Users/user/project`. If the CLI shows a confirmation step before the URL, note the keys in `remote-control.ts` and include them in the route.
- [ ] **Step 2: Failing tests:** the fixture yields the URL; a screen without it → null; the route reuses an existing URL without typing.
- [ ] **Step 3: Run** `pnpm --filter @forge-dev/core exec vitest run src/remote-control.test.ts` — FAIL; implement; run — PASS.
- [ ] **Step 4: Commit** `feat(core): hand a session to Claude Code's Remote Control`

### Task 16: Conversation screen

**Files:**
- Create: `packages/console/src/phone/Conversation.tsx`
- Modify: `packages/console/src/phone/NeedsList.tsx` (Allow/Deny, Reply's voice button, `ask` from `lastAgentText`), `packages/console/src/phone/config.ts`
- Test: `packages/console/src/phone/config.test.ts`

**Interfaces:**
- Consumes: Tasks 12–15 routes; `useDictation`, `transcribe`.
- Produces: `mergeConversation(prev: ConversationItem[], next: ConversationItem[]): ConversationItem[]` (dedupe by id, keep order) and `composerMode(card: PhoneCard, harness: string | undefined): 'reply' | 'resume' | 'readonly'`.
- Screen as the prototype: header (back, label, type · project · harness · state and wait, buttons Tools (Task 17), Open in Claude, Screen), messages (user right, agent left, tool lines), a permission card when the state is `permission` (from `entry.permission` and the parsed option labels via a `GET /api/cw/screen` read is not needed: the card offers Allow / Deny / "Allow for this session" and the server picks the option), composer with textarea, microphone (dictation fills the textarea), Send. Polls `/api/cw/conversation` every 2 s with `after` while open. `resume` mode shows "Resume" (Task 11's launch). Non-Claude harness: "The conversation is shown for Claude Code sessions" plus the Screen button. Open in Claude: shows the account ("Sign in to the Claude app as <account>") and opens the URL.
- [ ] **Step 1: Failing tests** for `mergeConversation` and `composerMode`.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/console exec vitest run src/phone/config.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS; `pnpm --filter @forge-dev/console build`.
- [ ] **Step 5: Commit** `feat(console): phone conversation with reply, permissions and Open in Claude`

## Phase 5 — Tools

### Task 17: Tools sheet and blocked-by-a-tool

**Files:**
- Create: `packages/console/src/phone/ToolsSheet.tsx`
- Modify: `packages/console/src/phone/config.ts`, `NeedsList.tsx`, `Conversation.tsx`
- Test: `packages/console/src/phone/config.test.ts`

**Interfaces:**
- Consumes: `toolsUrl`, `loadedMcps`, `toggleMcp`, `mcpChipState`, `needsRestart`, `sessionMcpsUrl` (`config/mcps.ts`); `/api/cw/terminal/kill` + `/api/cw/launch` for Restart.
- Produces: `toolBlock(tools: ToolsInfo | null, mcps: SessionMcps | null): { off: string[]; needsSignIn: string[] } | null` — null when nothing is off and every connector is connected; used only for sessions in `waiting`.
- Sheet rows: name, source tag (claude.ai purple), status line; a switch for MCPs and connected connectors; "Sign in ↗" for `needs_auth` connectors opening `https://claude.ai/settings/connectors`; local MCPs that need sign-in are not detectable through `/tools`, so no row is marked "On the Mac" unless `/tools` reports it (leave the copy ready, render only when a status says so). A changed switch shows "Restart to apply" (warning "This stops the current turn" when the state is `working`); Restart = kill then launch.
- Card line when `toolBlock` is not null: "Linear is off for this session" / "Notion needs sign-in", button "Turn on Linear" / "Tools".
- [ ] **Step 1: Failing tests** for `toolBlock`.
- [ ] **Step 2–4:** run (`pnpm --filter @forge-dev/console exec vitest run src/phone/config.test.ts`), implement, pass.
- [ ] **Step 5: Commit** `feat(console): tools sheet and blocked-by-a-tool on the phone`

## Phase 6 — Push

### Task 18: Web push

**Files:**
- Create: `packages/core/src/push.ts`
- Modify: `packages/core/src/phone-routes.ts` (push routes), `packages/core/src/phone-devices.ts` (subscriptions on the device record; removed on revoke), `packages/core/src/server.ts` (state listener), `packages/core/package.json` (`web-push`, `@types/web-push`), `packages/console/public/phone-sw.js`, `packages/console/src/phone/PhoneApp.tsx` (Enable notifications)
- Test: `packages/core/src/push.test.ts`

**Interfaces:**
- Produces:
  - `class PushNotifier { constructor(o: { file: string; devices: PhoneDevices; label: (key: string) => string; send?: (sub: PushSubscriptionJSON, payload: string) => Promise<{ gone: boolean }>; now?: () => number }); publicKey(): string; onState(key: string, entry: SessionStateEntry, prev: SessionStateEntry | undefined): void; dispose(): void }`
  - Sends when `entry.state` is `permission` or `waiting` and `prev` existed with another state or another `since`; coalesces per key for 10 s (last one wins); payload JSON `{ title: '<label>', body: 'needs a permission' | 'is waiting for you', url: '/phone/s/<project>/<sessionDir>' }`; a 404/410 from the push service removes that subscription.
  - Routes (allowed for phones): `GET /api/phone/push/key` → `{ key }`; `POST /api/phone/push/subscribe` (body = `PushSubscriptionJSON`, device from `x-forge-device`; 400 without a device); `POST /api/phone/push/unsubscribe`.
  - `phone-sw.js`: `push` → `showNotification(title, { body, data: { url }, tag: url })`; `notificationclick` → focus or open `url`.
  - Phone: "Enable notifications" in the list header menu when `Notification.permission !== 'granted'`; iOS outside standalone shows "Add Orky to the Home Screen first".
- [ ] **Step 1: Failing tests:** sends once for a waiting transition with label and no other text; coalesces two transitions within 10 s into one send; does not send on a first-seen entry; removes a subscription the service reports gone; keys are created once with mode 0600.
- [ ] **Step 2: Run** `pnpm --filter @forge-dev/core exec vitest run src/push.test.ts` — FAIL.
- [ ] **Step 3: Implement**; add deps with `pnpm --filter @forge-dev/core add web-push && pnpm --filter @forge-dev/core add -D @types/web-push`.
- [ ] **Step 4: Run** — PASS; `pnpm test`.
- [ ] **Step 5: Commit** `feat: push notifications to paired phones`

## Wrap-up

### Task 19: Docs, bundle check and end-to-end check

**Files:**
- Modify: `CLAUDE.md` (Key Files: the new core files and console `phone/`, `pages/Phone.tsx`; API Endpoints: `/api/phone/*`, the new `/api/cw/*` routes, the remote listener; Environment: `FORGE_PHONE_HOST`), `CHANGELOG.md` (Unreleased › Added: Orky on the phone; Fixed: proxied requests), `packages/platform/scripts/pack.mjs` only if `web-push`/`qrcode` need marking as external for esbuild.
- [ ] **Step 1:** `pnpm build && pnpm test` — all green.
- [ ] **Step 2:** `cd packages/platform && pnpm pack`, start the tarball's server with `FORGE_PHONE_HOST=<the Mac's LAN IP>` and repeat Task 7's curl checks against the packed build; open `http://<LAN IP>:<port+1>/phone` on a phone on the same Wi-Fi, pair with the 6 digits, check the list, a reply and a permission on a throwaway session.
- [ ] **Step 3: Commit** `docs: Orky on the phone`
