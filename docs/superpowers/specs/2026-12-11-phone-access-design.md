# Orky on the phone — design

Status: draft for approval · 2026-12-11

## Intent

Attend Orky's sessions from the phone when away from the Mac: answer a session that waits, approve or deny a permission, talk to a task that is running, and start new tasks by voice or by typing. The Mac (a MacBook Pro, Apple Silicon) is not meant to stay on all the time.

Why this shape: the agents run on the Mac, so a sleeping Mac has nothing to attend. Waking an Apple Silicon laptop over the network (Wake-on-LAN, "Wake for network access") is not reliable, and not at all on Wi-Fi, so the design does not depend on it. Instead the Mac stays awake **only while there is work and it is on power**, and the phone reaches it over a private network (Tailscale), never over the public internet.

## Goals

1. The Mac does not sleep while any session is live and it is on power; once everything is idle it sleeps as usual. On battery nothing changes.
2. Orky is reachable from the user's phone over Tailscale, with a token always required on that path, and HTTPS so the phone can use the microphone, install Orky to the home screen and receive push notifications.
3. Pairing a phone is scanning a QR code on the Mac. Each paired device can be revoked alone.
4. A phone layout built around three things:
   - **Needs you list**: sessions that need the user, with the action at hand (Allow / Deny for a permission, Reply or a voice reply for a waiting one), then working ones, then today's idle ones.
   - **Conversation** with one session instead of the terminal: the user's and the agent's messages, tool calls as one-line pointers, a permission as a card, quick replies, a text box and a microphone. The raw terminal is reachable read-only.
   - **New task**: by voice (the existing spoken start rules) or by a short form (type, project, text).
5. A session blocked by a tool shows it: when a session waits and it has MCPs turned off, or claude.ai connectors that need sign-in, its card and its conversation say so and offer the fix (turn the MCP on and restart; open claude.ai to sign the connector in; local MCP sign-in marked "On the Mac").
6. Push notifications when a session starts needing the user.

## Non-goals

- Waking a sleeping Mac remotely (Wake-on-LAN, a helper device). Revisit only if Orky moves to an always-on Mac mini.
- Starting work while the Mac sleeps (cloud sessions). A later, separate project.
- Harnesses other than Claude Code in the conversation view. They get the list and the read-only terminal screen; the conversation view says it is Claude Code only.
- Installing or configuring MCPs from the phone.
- A native app. The phone layout is the console served by Orky, installable as a web app.
- Detecting "the agent tripped on a tool" by reading what it wrote. Goal 5 uses session facts only.

## Anti-goals (a failure even if it works)

- Orky reachable from the public internet: no Cloudflare Tunnel, ngrok, port forwarding.
- Any path to the API or a terminal without a token from a non-local client. A reverse proxy that makes requests look local must not open the door.
- The master `FORGE_AUTH_TOKEN` inside a QR code, a screenshot or the phone.
- Terminal text, conversation text or code in push payloads, which pass through Apple's or Google's push servers.
- A Mac kept awake on battery or with nothing running, or kept awake after Orky quits.
- Breaking `npx orky-cw` or the desktop app for people who never turn this on (it is off by default).

## Constraints

- Local mode binds `127.0.0.1` and trusts loopback requests without a token (`origin-guard.ts`). That stays as is for the Mac's own console.
- Claude Code reads its MCPs only when it starts: turning one on means restarting the session (existing Restart flow: kill the PTY and reconnect, the conversation resumes).
- iOS delivers web push only to a web app added to the home screen (iOS 16.4+), and only over HTTPS. `getUserMedia` (the microphone) also needs HTTPS.
- Whisper runs on the Mac (`/api/voice/transcribe`); the phone only records and uploads 16 kHz mono WAV, as the console does today.
- The repo is public: no real client data in fixtures, mockups or docs.

## Approaches considered

**Keeping the Mac reachable**

| Approach | Trade-off | Verdict |
|---|---|---|
| A. Awake while sessions are live and on power, sleep otherwise | Small change in Orky; nothing new can start while the Mac sleeps | **Chosen** |
| B. Wake-on-LAN from an always-on device (Pi + UpSnap) | Extra hardware; unreliable on Apple Silicon, not on Wi-Fi at all | Rejected for a laptop |
| C. Cloud sessions when the Mac is off | Works with the Mac off, but not with the local environment (Docker on Kiri, session databases, CW accounts) | Later, separate |
| D. Always-on dedicated machine | Most robust; another machine to run | Out of scope |

**Reaching Orky from the phone**

| Approach | Trade-off | Verdict |
|---|---|---|
| A. Tailscale + a second Orky listener on the Tailscale address that always requires a token, `tailscale serve` in front for HTTPS | No open ports, no public exposure; needs Tailscale on Mac and phone | **Chosen** |
| B. Restart Orky with `FORGE_HOST` on the Tailscale address | Already supported, but moves the Mac's own console off loopback and needs a restart | Kept as fallback, not the path |
| C. Public tunnel (Cloudflare Tunnel, ngrok) | Anyone with the URL reaches a shell on the Mac behind one token | Rejected (anti-goal) |
| D. Claude Code Remote Control per session | Works today, but one session at a time, through Anthropic, no overview, no new tasks | Complementary, not the feature |

**The phone UI**

| Approach | Trade-off | Verdict |
|---|---|---|
| A. A phone layout of the console (own shell, shared stores and API) | Reuses state, voice, start logic; one bundle | **Chosen** |
| B. Make the desktop console responsive | The terminal-centred task page does not shrink well | Rejected |
| C. Separate app | Duplicates everything | Rejected |

**Approving a permission from the phone** (builder's call recorded here)

| Approach | Trade-off | Verdict |
|---|---|---|
| A. Type the answer into the session's terminal (the same keys the user would press) | Works with today's hooks; the Mac's terminal stays the source of truth | **Chosen** |
| B. Answer the `PermissionRequest` hook with a decision | Robust, but the hook would have to hold Claude Code until someone answers, which changes how approving works on the Mac | Rejected for now |

The user picked: keep-awake approach A with a 2-hour cap for waiting sessions, Tailscale, a device allowlist instead of the whole API, Claude Code's Remote Control as the full-control escape hatch, the phone layout as prototyped (`docs/design/visions/phone/mobile-v2.html`), tool fixes driven by session facts only.

## Design

### 1. Keep awake while there is work

- A `KeepAwake` service in core watches `StateTracker` and holds a system sleep assertion while the Mac is on power and either:
  - a live session is `working`, or was `working` in the last **20 minutes** (my call); or
  - a live session is `waiting` or `permission`, for at most **2 hours** after it started waiting (decided with the user), so a session left waiting overnight does not keep the Mac up.
  Otherwise it releases it. Display sleep is never prevented.
- Both the desktop app and the npm package: a `caffeinate -s -w <orky pid>` child (`-s` only holds on AC by itself; `-w` ends it with Orky), killed on release; the power source for the status line comes from `pmset -g ps`. (Planning call: the server runs in Electron's main process too, so one mechanism covers both.)
- Off by default; switched on in the new Phone settings. The phone header shows the state ("on power · awake while 3 run", "awake 1 h 20 m more for task-142", "on battery · will sleep").
- Lid closed still sleeps a laptop without an external display; the settings say so. No `pmset disablesleep`.

### 2. Remote listener and its guard

- New setting "Phone access" (local mode only). When on, Orky starts a **second HTTP + WebSocket listener** bound to the Mac's Tailscale IPv4 (read from `tailscale ip -4`; refuse to start without one) on the same port + 1 by default.
- Every request on that listener needs a device token (below) or `FORGE_AUTH_TOKEN`; the loopback trust of `origin-guard.ts` does not apply to it, whatever the `Host` header says. The decision is made by which listener accepted the socket, never by headers.
- **A device reaches only what the phone layout needs** (decided with the user), an allowlist enforced on the remote listener:
  - read: `/api/health`, spaces, one session, session states, review state, `/tools` and session MCPs, harnesses, agents and models (read), usage, the conversation, the read-only screen, voice status;
  - act: `/api/cw/start`, reply, permission answer, Remote Control handoff, `PUT` session MCPs, terminal kill (for Restart), `/api/voice/transcribe`, push subscribe/unsubscribe for its own device;
  - the phone shell's static files and `/pair`.
  Everything else answers 404 on that listener: modules, Infra and session environments, skills and plugins, Kioku, Liveframe, accounts and logins, project management, editors, the writable terminal WebSocket, and `/api/phone/*` management (pairing, devices, keep-awake, on/off), which only the Mac's own console reaches. `FORGE_AUTH_TOKEN` on the remote listener gets the same allowlist.
- The loopback listener also refuses requests that carry `X-Forwarded-For` / `Forwarded` / `X-Forwarded-Host` without a token, so a proxy pointed at `127.0.0.1` cannot ride the local trust.
- HTTPS: Orky shows the exact command `tailscale serve --bg --https=443 http://<tailscale-ip>:<port>` and checks for it (`tailscale serve status --json`); it can run it on a click. The phone uses `https://<machine>.<tailnet>.ts.net`.
- Settings also recommend Tailscale's device approval and an ACL that limits the Mac's port to the user's own devices; Orky cannot set these.

### 3. Pairing and device tokens

- Phone settings show **Pair a phone**: a QR code of `https://<machine>.<tailnet>.ts.net/pair?code=<one-time code>`, and the same code as **6 digits** to type. The code is random, single use, valid 5 minutes, and 5 wrong tries end it.
- Two ways in, because an iOS home-screen web app may not share Safari's cookies: scan the QR in the browser, or open the installed web app, which shows a pairing screen when it has no device cookie and takes the 6 digits. Pair inside the installed app when push is wanted.
- `/pair` exchanges it for a **device token** (random 32 bytes), stored hashed in `<dataDir>/devices.json` with a name (from the user agent, editable), created and last-seen times. The phone gets it as an HttpOnly, Secure, SameSite=Strict cookie (`forge_device`), max 90 days.
- Settings list paired devices with Revoke. Revoking deletes the hash; the next request from that phone gets 401.
- The master `FORGE_AUTH_TOKEN` keeps working for scripts as today but is never shown as a QR.

### 4. The phone layout

- Served at `/phone` by the same console bundle with its own shell (`PhoneApp`), and a web app manifest + service worker so it can be added to the home screen. The desktop console is unchanged. A phone opening `/` is redirected to `/phone`.
- Look: Aurora+ tokens from `theme.css`, as in the prototype `docs/design/visions/phone/mobile-v2.html` (clickable; made-up data).
- Data comes from the existing endpoints and stores (`/api/cw/spaces`, `/api/cw/session-states`, `/api/cw/start`, `/api/voice/*`, `/tools`, session MCPs).

**Needs you list.** Uses `laneSessions` / `stateCounts` from `config/lane.ts`. A permission card shows the tool and a short target (needs §5's permission detail) with Allow / Deny; a waiting card shows the agent's last message (first ~200 characters) with Reply and a hold-to-talk voice reply that sends straight to the session. Then Working, then Idle today. Header: Orky, power/awake line, LED counts.

**Conversation.** Claude Code only. Messages from the session's transcript (§5). Tool calls collapse to one-line pointers (tool + target, never output). A pending permission appears as a card with Allow, Deny and "Allow … for this session" when the prompt offers it. Quick replies are the options the agent offered when they can be read reliably; otherwise none. Text and voice go to the session through `PTYManager.typeLine`. A Terminal button shows the headless screen (`terminal-screen.ts`) read-only. Other harnesses: the header and the read-only screen only, with a note.

**New task.** A bottom sheet with two modes. Say it: record, transcribe, read with `config/voiceCommand.ts`, show what it understood and start after 3 s unless cancelled (as `VoiceCommand.tsx`). Type it: type chips, project chips, a text box; account, harness and model come from the Agents page defaults. Both start through `quickStart`'s rules (`config/quickStart.ts`), including its redirects: a start that would need New task's choices says "Finish on the Mac" instead.

**Open in Claude** (Conversation header): the full-control escape hatch, since the phone never gets a writable terminal. Orky types `/remote-control` into the session (as `POST /terminal/command` does), reads the session URL Claude Code prints from the headless screen, and returns it; the phone opens it in the Claude app or claude.ai, where the session can be driven fully. The sheet names the session's CW account, because the phone's Claude app must be signed in to that same account. A session that already has Remote Control on reuses its URL. Claude Code only; the minimum Claude Code version is checked and a clear message is shown below it. This path goes through Anthropic, unlike the rest of the feature.

**Tools sheet** (Conversation header → Tools): the session's MCPs from `/tools` and its session MCP list; switches for turn on/off with "Restart to apply" (existing flow); claude.ai connectors with `needs_auth` get "Sign in ↗" to claude.ai's connector settings; local MCPs that need sign-in are marked "On the Mac". When the session is `working`, Restart warns that it stops the current turn.

**Blocked by a tool** (goal 5): a waiting session whose session has turned-off MCPs or `needs_auth` connectors gets a line on its card and a card in its conversation pointing to the Tools sheet. No reading of the agent's text.

### 5. Server additions

- `GET /api/cw/conversation/:project/:sessionDir?after=<cursor>`: messages from the session's Claude Code transcript (path from hooks, `transcriptPath`), as `{ role: user|agent|tool, text?, tool?, target?, at }`, newest 200, with a cursor for polling (every 2 s while open). Tool results and thinking are left out; tool calls use `toolTarget` from `subagents.ts`. 404 when no transcript is known.
- Permission detail: `StateTracker` keeps, for a `PermissionRequest` hook event, the tool name and a `toolTarget` pointer (never the full input), exposed in `/session-states` as `permission: { tool, target }`.
- `POST /api/cw/permission/:project/:sessionDir` with `{ answer: allow | deny | allow-session }`: only while the session's state is `permission`; types the keys the prompt expects into the PTY. The key mapping is checked against the screen (`terminal-screen.ts`) before sending, and refuses with 409 when the screen does not show the expected prompt. Fixtures under `__fixtures__/terminal/claude`.
- `POST /api/cw/reply/:project/:sessionDir` with `{ text }`: `typeLine` into a live Claude Code session; 409 without a terminal or while in `permission`.
- `POST /api/cw/remote-control/:project/:sessionDir`: starts or reuses Claude Code's Remote Control in a live Claude Code session and answers `{ url, account }`; 409 without a terminal, 504 when no URL shows on the screen in 15 s. The URL pattern is proven with a fixture of the real output.
- `/api/phone/*` (local mode only, Mac's own console only): status (Tailscale found, IP, serve configured, listener on, keep-awake state), on/off, pairing code, devices list and revoke, keep-awake on/off, push subscribe/unsubscribe.

### 6. Push notifications

- Web Push with VAPID keys generated once into `<dataDir>/push.json` (0600). The phone subscribes from the installed web app; subscriptions stored per device and removed on revoke.
- Sent when a session enters `permission` or `waiting`, detected on the server from `StateTracker` (the same transition `useSessionStates` notifies on), at most one per session per state change, coalesced within 10 s, to every paired device with a subscription. The Mac's browser notifications in `useSessionStates` stay as they are.
- Payload: session label and state only ("task-142 · needs a permission"). Tapping opens its conversation.
- Only sent while the Mac is awake, which is exactly when sessions change.

### Delivery order

Each step is useful alone and ships behind the Phone access setting:

1. Keep awake (§1).
2. Remote listener, guard hardening, pairing and devices (§2, §3) — with this alone the current console works on the phone.
3. Phone layout: list, new task, read-only screen (§4 without conversation).
4. Conversation, reply, permission answer, Open in Claude (§4, §5).
5. Tools sheet and blocked-by-a-tool (§4).
6. Push (§6).

### Phone access off

Turning Phone access off closes the remote listener, ends pending pairing codes and removes the `tailscale serve` entry Orky made (Orky records the entry it created and removes only that one). Paired devices are kept so turning it on again needs no re-pairing; Revoke removes them. Quitting Orky leaves the serve entry (it points at a closed port) and the next start reuses it.

## Left to the builder

- Exact names of components, routes and settings fields beyond those named here.
- The precise keys for each Claude Code permission prompt variant, proven with fixtures.
- How the phone layout shares code with the desktop console (shared stores are expected; layout components are new).
- Polling intervals other than those stated, and caching of `/tools` on the phone.
- Whether the remote listener's port is configurable in the settings (default: main port + 1).

## Calls I made (for review)

- 20 minutes of inactivity before letting the Mac sleep.
- A second listener instead of moving Orky to `FORGE_HOST`, and the forwarded-header refusal on loopback.
- Device tokens via a one-time QR code instead of the master token; 90-day cookie.
- `/phone` as its own shell in the same bundle.
- Permission answers typed into the terminal, checked against the screen first.
- A 6-digit code typed in the installed web app as the second way to pair.
- Push to every paired device; the Mac's browser notifications unchanged.
- Orky removes the `tailscale serve` entry it made when Phone access is turned off, not on quit.
- Push payload limited to label and state.
- Off by default; local mode only.
