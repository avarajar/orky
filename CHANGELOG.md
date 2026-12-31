# Changelog

## Unreleased

## 0.1.91 (2026-12-31)

### Changed

- A task's Linear id comes before its title everywhere: the sidebar, the bar of open sessions, the session page, Home, projects, search and notifications.

## 0.1.90 (2026-12-30)

### Changed

- Opening a paused session starts it where it was, with no "Open it again" to press. One marked as done still asks first.

### Fixed

- Stop no longer says "The session is not working" when the turn ended just before you pressed it.

## 0.1.89 (2026-12-30)

### Added

- A Stop button next to Send while a Claude Code session works: it ends the turn and leaves the session open. A message it had not begun to answer comes back to your reply.

## 0.1.88 (2026-12-30)

### Added

- The Mac app comes as a DMG on every release, linked from the website and the README.
- The Mac app installs and updates CW by itself, like the npm package, so it works on a Mac that never had it. If it cannot, it says why.

### Changed

- Open sessions sit in a bar over the page instead of at the foot. On a small window they stay at the foot.
- Opening a session puts the caret in its reply, also with ⌘← and ⌘→, so you can write right away. When a session asks something with buttons, 1, 2 and 3 still answer it. Esc leaves the reply for the other shortcuts.
- ⌘← and ⌘→ go through the whole bar, also the sessions that wait and are not open yet, so they work with one session open or none.
- ⌘← and ⌘→ also move between sessions from a reply with a draft, once the caret has nothing left to cross.

### Fixed

- A session's terminal pane no longer takes the caret from the reply when you move to that session.

## 0.1.87 (2026-12-30)

### Added

- Home shows what waits on you: the most urgent session, permissions first, is in front with its exact command or question, and 1, 2 or 3 answers it and brings the next one.
- Each project has its own page with a goal, a brief, decisions and material (notes, links and images), next to its sessions, pull requests, base branch and start instructions.
- A session opens on its conversation, with the reply box and the agent's questions in place, and has a plain terminal in the same folder beside it. The agent's own screen is one click away.
- Orky opens with a short animation, once per window. Any key or click skips it, and it stays off with reduced motion.
- The key that dictates, right ⌥, shows beside the microphone and in the list of keys.
- All sessions, with search and filters by state, project, account, kind and agent.
- Pasting the link of a pull request picks the project it belongs to.
- Copy a project's repository link from its page and its menu.
- Hold Option to see every key where it works. Space goes to the next session that waits.

### Changed

- New look and layout for the console and the phone: neutral surfaces, the system font, and colour only where it means something. Projects and their sessions live in the sidebar, and open sessions in the bar at the foot.
- New sessions start from one box that holds the kind, agent, model, base branch and MCPs.
- Sessions started from the console, by hand or by voice, now run without asking for permission; the start box says so. Sessions started from the phone still ask.
- Accounts, Agents, Skills, Prototypes, QA, Memory, Infra and Phone moved to the Pages menu (M).
- The website shows recordings of the real console over invented data.

## 0.1.86 (2026-12-29)

### Changed

- A Linear issue that moves to another status no longer counts as a new update or sends a notification: its current status shows beside the session in the task list, in its Updates and on the phone, and the change stays under Earlier. A changed issue title now counts, like a changed description.

## 0.1.85 (2026-12-29)

### Added

- Approve when my changes are in: a switch on each review, off at first. When commits arrive after your GitHub comments and the checks pass, an agent without tools checks every comment against the new code; if all are done Orky approves that commit in your name, once, and says so in the list, the session and a notification. Anything missing or unclear is listed under the pull request and never approved. Only comments you wrote on GitHub count, and it works while Orky is open.

### Changed

- A review session's pull request has an Approve button instead of Merge: it approves on GitHub the commit you saw and does nothing else. It reads Approved once you approved the latest commit, and is off on a pull request you opened. The task list and the session say Approved by you, or New commits since your approval.

## 0.1.84 (2026-12-21)

### Added

- Pull requests on the session page show their status (Ready to merge, Needs review, Checks failing, Conflicts, Merged…), why, and when GitHub was last read (every minute while the tab is open, reviews included, or with a click). Open ones have a Merge button, on only when GitHub lets them merge; it asks first, with the repository's merge methods, and merges only the commit you saw.

### Fixed

- Next release and Today read Linear again: claude.ai's Linear connector renamed its tools and changed their parameters and answers, so Next release stopped with "the tool has not been granted yet" and Today lost its Linear entries.

## 0.1.83 (2026-12-18)

### Added

- Updates for edits: a comment someone edits on Linear, Notion or GitHub comes back as new with an Edited tag (your own edits only update its text), and a changed Linear description or status, Notion page or pull request description becomes an update with a short diff; Linear and Notion do not say who edited the ticket or page, so your own edits there show too. Re-signed file links are not taken for edits. The phone's session view shows Updates for every watched session, with the earlier ones to read.

## 0.1.82 (2026-12-18)

### Fixed

- A general session on Codex, Pi or OpenCode can pick its model (New task, the start card, start by voice, the phone and agent profiles); it reaches the harness through `cw launch --model`, which needs the CW that comes with this version.

## 0.1.81 (2026-12-18)

### Fixed

- Orky.app lists Codex's models (Astra, Sol, Luna…) in New task, the start card and Agents, and shows Codex's usage limits: it started Codex's app server without the login shell's PATH, so `codex` could not find `node` and quit.

## 0.1.80 (2026-12-17)

### Added

- Updates for closed sessions: Orky also watches tasks and reviews CW keeps active with their terminal closed, every 10 minutes (hourly once a session has not been opened for 15 days), bots included. A rising count raises a browser notification (the click opens the tab and its Updates drawer), the lane lists them under New comments with Read, paired phones get a push saying how many comments are new and where (never what they say), and the phone layout lists them under New comments with a sheet to read them, mark them seen or send one to the agent.

## 0.1.79 (2026-12-17)

### Added

- Updates: while a session's terminal is open, Orky reads new comments on its Linear issue and Notion page (through the account's claude.ai connectors, without a model) and on its pull requests (with `gh`), every 2–3 minutes. The session header gets an Updates figure (the unseen count in an LED well, one tile per source in its service's colours, red when a source can't be read), the right panel a one-line summary, and both open the Updates drawer: each source with its title, a pull request's review verdict and how many comments it has, then the new comments in full (a review comment with the lines of code it is about) with Send to agent (pastes it into the terminal without Enter) and Seen, also on S and E, J and K to move, ⇧U to open it; rows, lane cards and tabs show how many are unread. What was there when Orky first looked, and your own comments, never count as new.

## 0.1.78 (2026-12-16)

### Added

- Base branch: each project can set the branch its tasks start from (Base branch on the project banner), and New task can pick another for one task, typed with suggestions from the repo's `origin` branches (↻ fetches them). Orky passes it to `cw work --base` and refuses a branch `origin` does not have; empty keeps CW's default, the repo's `origin/HEAD`.

## 0.1.77 (2026-12-16)

### Fixed

- Start instructions paste Notion pages without the markup that only weighs on a session (comment threads, mentions, callouts, the table of contents); an RFC went from about 22k to 14k tokens. Code blocks are left as they are.
- The Start instructions drawer warns when what every session gets passes about 4k tokens.

## 0.1.76 (2026-12-16)

### Added

- Start instructions: each account (Accounts page) and each project (its banner) has a Start instructions drawer with text and Notion pages that every new `cw work` session starts with, after CW's own steps. A project's replace its account's. Each Notion page is read once under the account, through its Notion connector, and that copy is pasted into every session; Refresh reads it again and shows what changed before you keep it. The first time an account's drawer opens, its old `work_init.md` and `work_resume.md` are brought in to edit, and moved to `templates/backup/` on save. Needs a CW with start instructions.

## 0.1.75 (2026-12-12)

### Fixed

- Picking an option of a menu on the phone (the folder trust question, a question Claude asks) answered "Not sent": the phone's gateway let the route through for reading but not for sending.

## 0.1.74 (2026-12-12)

### Added

- The phone answers Claude Code's menus, not only Allow and Deny: the folder trust question a new project asks and the questions Claude asks with options show as one button per option (with its description), and the Mac moves to the option, checks the screen and only then presses Enter. Checkbox menus and "Type something else" still go to the Mac.

### Fixed

- A session stopped at the folder trust question shows as waiting on you again: Claude Code now writes its menu footer in lower case, which Orky did not recognise, so it looked idle.

## 0.1.73 (2026-12-12)

### Added

- Keep the Mac awake has two modes on the Phone page: While sessions need it, where you now pick how long a session waiting on you holds the Mac up (2, 4, 8 or 12 hours, or no limit), and Always on power, which keeps it awake whenever it is plugged in so the phone can start or resume anything. The phone's header says which one holds it.
- Also on battery while a session works, a switch under Keep the Mac awake: unplugged or in a power cut, the Mac does not sleep while a session works (`caffeinate -i`), so a long task is not cut off halfway; it sleeps as usual once nothing works.

## 0.1.72 (2026-12-12)

### Added

- The phone can close a session, as closing its tab does on the Mac: Close on every card that needs you and in a conversation's header (tap twice) stops its terminal, so it no longer waits on you, and leaves it listed to resume later.

### Fixed

- Closing a session whose terminal had already exited with an error (from the phone or by closing its tab on the Mac) no longer leaves it waiting on you.

- Sessions started from the phone show up in the Mac's console within a couple of seconds, without a reload: the console fetches the session list again when a live terminal it does not list appears, and when its tab comes back into view, and the list includes a session launched headless before CW has written it.

## 0.1.71 (2026-12-12)

### Added

- The phone lists every open task under All tasks, folded at the bottom of its home, with a search by task, project or ticket, so an old one can be picked up and resumed from the phone.

### Fixed

- Chrome on Android offers to install Orky as an app on the phone, not only to add a shortcut: the web app manifest now has the 192 and 512 px icons Chrome asks for.

## 0.1.70 (2026-12-12)

### Changed

- The phone waits 2 minutes without an answer from the Mac, not 20 seconds, before it shows "Can't reach the Mac".

## 0.1.69 (2026-12-12)

### Fixed

- The phone no longer flashes "Orky is not reachable" while the Mac is awake: a read the network drops is tried again once, and the banner shows only after the Mac has not answered for 20 seconds (requests get lost now and then over Tailscale's relay and when the phone moves between Wi-Fi and mobile data). It now reads "Can't reach the Mac: it may be asleep, offline or off Tailscale."

## 0.1.68 (2026-12-12)

### Added

- Phone access works with Tailscale in userspace mode, for a Mac where a managed VPN such as Cloudflare WARP keeps the Tailscale app from connecting: run Homebrew's `tailscaled --tun=userspace-networking` with its socket at `~/.forge/tailscale/tailscaled.sock` (or set `FORGE_TAILSCALE_SOCKET`), and Orky talks to it there, listens on this Mac only and reaches the phone through `tailscale serve`.

## 0.1.67 (2026-12-12)

### Added

- Orky on the phone: turn on Phone access on the new Phone page, install Tailscale on the Mac and the phone, and pair the phone with a QR code or six digits. The phone gets its own layout at `/phone`: the sessions that need you with Allow and Deny for a permission and a typed or spoken reply for a waiting one, a session's conversation instead of its terminal (Claude Code), the terminal's screen read only, a new task by voice or by typing, a session's tools with switches and a restart, Open in Claude to continue a session in the Claude app through Claude Code's Remote Control, and push notifications when a session starts needing you. Each phone gets its own token that the Mac can revoke, and reaches only what this layout needs; Orky stays off the public internet.
- Keep awake: while it is on and the Mac is on power, Orky keeps it from sleeping as long as a session works (and 20 minutes after) or waits for you (up to 2 hours), and lets it sleep otherwise.

### Fixed

- A request that reaches Orky through a proxy (`X-Forwarded-For`, `Forwarded`, `X-Forwarded-Host`) no longer counts as coming from this machine.

## 0.1.66 (2026-12-12)

### Fixed

- A task's pull requests are found when the team opens them from another branch that carries the task's commits (such as `merge/<task>-to-dev` and `merge/<task>-to-uat`): Orky now also asks GitHub for the pull requests that contain the task's latest commit, so the task page and the task row show them.

## 0.1.65 (2026-12-12)

### Added

- Every pull request of a task: a branch with pull requests to several bases (dev and uat, or one per release) shows the open and merged ones on the task page (closed ones are left out), each with its title, base, state, checks, review and author, and the task row names them. A review session shows its own pull request the same way. Second opinion picks which open pull request to review.

### Changed

- Next release module: an issue of yours counts in a release when any of three places names it: the Linear release, the release label (`{version} Release Candidate` by default, Release label in the settings) or the release's section of the Notion tracker. Each row marks the three (✓ or ✗; a place that could not be read shows nothing) and says in one line whether they agree: "In all three", "Only in Notion", "Not in the Linear release". The summary counts the issues missing from any of them. The tracker is now read whole, so its dates and ✅ marks come from the page itself.
- Module SDK 1.3: `ctx.agent.run` takes `keepToolResults` and gives back those tools' raw results with the input of each call in `toolResults`, even one too large for the model to see. Headless agent runs no longer leave their transcripts in the account's `projects` folder.

## 0.1.64 (2026-12-11)

### Added

- Model picker: New task and the start card list the models each account really has on its harness, read from the harness itself (Claude's models API with the account's sign-in, Codex's app server, `opencode models`), so new models show up without an Orky update. Default stays the default; any other name can still be typed. Pi has no list yet, so it takes a typed name.
- Agents page: named profiles of a harness and a model (Opus thinker, Codex reviewer…), with suggested ones to start from, and which profile tasks, reviews, loops and general sessions start on. The start card, New task and the spoken start use them.
- The start card picks the agent before starting: Default, any profile ready for the account, or Custom for a harness and model by hand. It goes back to the default after each start. New task shows the profiles as chips that set its harness and model.
- Second opinion: a task with a pull request gets a button on its page that starts a review of that pull request on another harness (Codex reviewing what Claude Code wrote, or the other way round), the reviews' profile first.

## 0.1.63 (2026-12-11)

### Changed

- Next release module: a new page. The release, the days to its target in an LED well and links to its Linear release and to its own section of the Notion tracker lead it, then your issues grouped by who they wait on (you, others, done). An issue that already has a task in Orky offers Resume (or Reopen when it is done) and opens that same session instead of starting another; one without a task starts exactly as the task list's start card does, or opens New task filled in when it needs a choice. A Notion tracker that could not be read is said so instead of disappearing.
- Module SDK 1.2: views get `forge.startTask(project, task)`, and `ctx.sessions.list()` gives each session's CW status.

## 0.1.62 (2026-12-11)

### Added

- Next release module (not bundled, load with `orky module dev modules/mod-next-release`): for one CW project it shows the next release and the one after, with the target date from a Notion release tracker and the Linear stage, and lists your Linear issues in each with their status (in progress apart from waiting on review or QA), a link to Linear and Start, which opens a work session for the issue. Set the project and the tracker page in its settings.

## 0.1.61 (2026-12-11)

### Added

- A session's MCPs, plugin MCPs and claude.ai connectors (Gmail, Monoku OS, Claude Docs…) can now be turned on and off from the session page's right panel. A click saves the choice for that session only. A session that is open marks the chips that change on the next start and offers "Restart to apply", which reopens the same conversation with the new list. A closed session uses it the next time it opens. Defaults for new sessions are unchanged.

### Fixed

- A session started from an Orky running inside another Orky session no longer inherits that session's turned-off MCPs.

## 0.1.60 (2026-12-09)

### Fixed

- Infra: a project's own Postgres and Redis that hold open sessions' environments are no longer called idle or suggested to stop. They show as in use, with the sessions that rely on them, and Stop or Remove first warns that those sessions lose their database and Redis.

## 0.1.59 (2026-12-09)

### Fixed

- Session environments: a project whose Postgres is stopped no longer says its base copy is "not made yet". The card shows when the copy was made and that Postgres starts when a session needs it. A session database whose size cannot be read shows "—" instead of "0 B". A Postgres container that was removed, or a running one that refuses the query, is reported as such, with the reason, instead of as stopped.
- Session environments: the card's header warns when the project is on but sessions get no database yet, instead of saying they get their own environment.
- Session environments: the variables editor explains itself. It says what goes in each column and that Orky fills in every value. The options are grouped into "different in every session" and "same in every session", each row says what its choice is for, a warning shows when no variable differs per session, and an Examples section shows the rows a URL-style app and a pieces-style app need.
- Session environments: Settings opens below the project's status line instead of pushing it down. The Postgres user is labelled, and the Redis line no longer breaks apart.

## 0.1.58 (2026-12-09)

### Added

- Every session's terminal gets `DOCKER_HOST` pointing to the runtime the Infra page reads (Kiri), so `docker` and `docker compose` run by an agent go there even when another runtime is the docker CLI's current context.
- The Infra page warns when the `docker` command on this Mac points somewhere else (for example OrbStack after it started and took the context back), with Use Kiri to switch the context.

## 0.1.57 (2026-12-08)

### Fixed

- Session environments: a set-up project whose Postgres is stopped no longer gets stuck. Its Postgres and Redis start on their own when the base copy is made or a session starts, Settings shows the saved setup with the variable lists instead of asking to run `docker compose up`, and the card says the Postgres is stopped and starts when needed.

## 0.1.56 (2026-12-08)

### Changed

- Session environments take one button. Any project with a Postgres in Docker shows a compact row with Turn on, whether its Postgres runs, is stopped or only sits in its compose file: Orky starts it (the containers, or the project's `docker compose up -d` for the Postgres and Redis services), waits until it takes connections, then copies and switches on. Projects without a Postgres fold into one line. In Settings each variable is a name plus what it holds, picked from a list (the session's database URL, its database name, user, password, port, host, the session's Redis URL or index); only Custom shows a value to write, with the pieces to insert.

## 0.1.55 (2026-12-08)

### Added

- Session environments set themselves up. The Infra page lists every CW project with what it needs:
  - **Turn on:** for a project whose Postgres runs in Docker. One click picks the database the container declares, names the variables from the project's `.env.example` or `.env` (names only, never values), makes the base copy and switches it on.
  - **Start Postgres:** for one whose container is stopped.
  - **The `docker compose … up -d` command to copy:** for one whose compose file has a Postgres nothing started.
  - **Listed as having nothing to copy:** projects without a Postgres in Docker.

  A base copy older than 7 days is made again on its own, hourly, whenever nothing is connected to the source database, so sessions do not clone stale data. Set up by hand stays for anything the guess gets wrong.

## 0.1.54 (2026-12-07)

### Changed

- Infra's Session environments speak plainer: the database copy sessions clone from is the base copy (Make base copy, Refresh copy) instead of a template, Edit is Settings, and the variables are rows of a name and a value with buttons that insert `{db}`, `{pg.user}`, `{redis.index}` and the rest at the cursor. Under each variable you see what a session would get, password hidden, or which piece is not set up. Step titles say "1 unused image" and "1 loose volume".

## 0.1.53 (2026-12-07)

### Added

- Session environments. On the Infra page, a project that runs a Postgres can give each task and review session its own database, cloned in seconds from a template of the database you pick, plus its own Redis index. The session's terminal gets `DATABASE_URL` and `REDIS_URL` (the variables and their templates are yours to edit), so the agent's tests and dev server use the session's database instead of the shared one. Mark done drops the database, its `test_` twin and the Redis index. Set up, the template and each session's database with its size live on the Infra page, with Drop for one whose session is gone. Nothing is written to the project's repo, and passwords are read from the container, never stored in the setup.

### Changed

- Infra: removing a stack that is not orphaned (stopped, or idle with no session) takes only its containers. Its volumes stay unless you tick each one in the confirmation, and volumes of 1 GB or more are marked as data. Orphaned stacks (their session marked done, or their folder gone with no session) still go whole. A stack whose session is still open is never called orphaned, even when its folder is missing; closing its tab in Orky leaves the session open.

## 0.1.52 (2026-12-07)

### Added

- Infra page. It opens with one sentence on what needs you and what clearing frees, a disk meter split into what is kept and what can go, and the steps to take in order, each with what goes, why, how much and one button (pick which images or volumes with checkboxes). Below, everything on your Docker runtime grouped by CW project and compose stack: each stack says whether it is in use, idle (running with no open session: Stop), orphaned (its session closed, its worktree gone, or no session owns it: Remove) or stopped, with the disk its containers and volumes hold. Unused images, loose volumes and the build cache are listed with what removing them frees. Nothing is removed without a confirmation that lists what goes; protected volumes are never removed, and a running stack is never called orphaned. The sidebar's Infra entry shows how many stacks to stop or remove, and the total to free once it passes 20 GB. Orky finds Kiri's socket first (`~/.kiri/run/docker.sock`), then `/var/run/docker.sock`; `FORGE_DOCKER_SOCKET` picks another. Local mode only.

## 0.1.51 (2026-12-03)

### Added

- Start a session by voice. Hold Shift and right ⌥ (or tap V, or pick Start by voice in ⌘K) and say it: "una sesión general en orky saltando permisos", "la del ticket MON 123 en kioku", "una review de la PR 45 en orky con opus", "una tarea en orky para arreglar el login" or "una sesión en orky con lo que copié". Speech is transcribed on this machine as with dictation and read with plain rules, in Spanish or English: the type, the project (even when Whisper spells it oddly), the account, the harness, the model and whether to skip permissions; a ticket id however Whisper wrote it (after "ticket", "tarea", "task" or "card", in capitals, or with a team key seen in your sessions), a PR number or what is on the clipboard (a link, a PR number or a Linear id). A card shows what was understood and starts it after 3 seconds; Enter starts it now, Esc stops it, Edit opens it in New task. When something is missing (a project, what to work on, a loop's prompt) the card says so and waits. A command that names a session already running (its ticket, PR or task in that project) opens it instead of starting it again, and "retoma", "continúa" or "abre la sesión de…" finds a running one by its project, type or a word of its name ("retoma la de notificaciones"). Say "sin MCPs" to start without any, "con todos los MCPs" to load them all, or nothing (or "solo los MCPs por defecto") for the defaults.
- Default MCPs. A new Claude Code session loads only the MCPs you choose as defaults (for example Linear, GitHub, Slack and Notion) and starts without the rest, in New task, the start card and by voice. In New task the others show crossed out and one click loads them; Load defaults, all or none switches them at once, and Make this the default saves what is on now. Until a list is saved every MCP loads, as before. The list lives in `~/.forge/mcp-defaults.json`.

## 0.1.50 (2026-12-03)

### Added

- Rady, a new page under Modules, shows every project's agent sessions on one board with four columns: Waiting on you (an agent asks for permission or a reply, checks fail, changes were requested), Half done (no agent running and work left behind: a PR nobody reviewed, commits never pushed, uncommitted changes, a branch pushed without a PR), In QA (merged into develop or uat) and Ready to close (merged into main or a release). Each session sits in one column only. It reads what Orky already has: sessions, their live state, git and the pull request, and for tickets whose branch has no PR of its own, the PRs that name the ticket. Project tiles on top show how much each project has in each column. Pick a card to see what happened in plain words, ask "Where did it leave off?" (a headless agent reads the branch, its commits and the task notes and suggests continuing, closing or discarding) and decide: respond, continue with a message you send, snooze, pause on purpose, close or discard with a reason. Closing warns when work could be lost. History lists what closed and the reasons for discards, with notes from Kioku project brains. Its banner over the task list is off by default; turn it on in Rady's settings.


## 0.1.49 (2026-12-03)

### Added

- A Claude Code session's page shows its agents as a small isometric building at the top of the right panel. The main agent sits in the big room in front. Each subagent gets its own room, which lights up when it starts, glows orange when it needs your approval and goes dark with a check when it finishes. A list under the building shows each subagent's type, task, current tool, tool count and time. Clicking a subagent opens a drawer with what it was asked, every tool it called and its answer. It reads the hooks Orky already gives the Claude Code sessions it launches, so nothing needs installing; other harnesses don't show it.

### Fixed

- Closing a general session's tab no longer removes it, so opening it again from + or the task list no longer says "Session not found". Mark done is what removes it, as with other sessions.

### Changed

- Opening a general session again picks up its last Claude Code conversation where it left off, instead of starting a new one, as long as that conversation is still on disk.
- A general session without a name is listed by the first thing you asked it, so several general sessions are easy to tell apart.

## 0.1.48 (2026-12-03)

### Changed

- The npm package is now `orky-cw`: `npx orky-cw` starts it, and installs the `orky` command. `forge-cw` and its `forge` command keep working. Every release still publishes `forge-cw` too, so existing installs keep updating. Server and CLI messages say Orky. `~/.forge`, the `FORGE_*` variables and the module SDK keep their names.

## 0.1.47 (2026-12-03)

### Changed

- Forge is now called Orky in everything you see: the browser tab, the sidebar, the favicon and messages, and the macOS app (`Orky.app`, its icon, menu and menu bar icon; the release zip is `Orky-<version>-mac-<arch>.zip`). Installing `Orky.app` removes an older `Forge.app` and keeps its macOS permissions and its window data. The npm package (`forge-cw`), the `forge` command, `~/.forge` and the `FORGE_*` variables keep their names for now.
- The console has a new look, Aurora+: a deep indigo night base with Bricolage Grotesque headings and Onest text, and color you can see at a glance. Each task row is its own strip that opens with a block in its type's color (icon and word), with idle and exited rows quieter. A row that needs you gets a ring in its state color, and rows lift a little on hover. The start card takes the color of the type you pick, and the type chips are filled or tinted to match. The top bar shows its counters and budget as a scoreboard, and lane cards carry a state sticker and a numbered slot.

## 0.1.46 (2026-12-02)

### Fixed

- A general session started without a folder ran in the home folder, where Claude Code reads Pictures, Music, `/Volumes` and other apps' data, so Forge.app asked for those permissions on every start. It now runs in a folder of its own, `general` in Forge's data folder; a session given a folder still runs there.

## 0.1.45 (2026-12-02)

### Fixed

- Sessions opened from a Forge that was started inside a Claude Code session saved no transcript, so closing one and opening it again said no session was found. Forge no longer passes that session's markers (`CLAUDE_CODE_CHILD_SESSION` and the rest, and its `CLAUDE_CONFIG_DIR`) to the sessions, logins and CW commands it starts.
- Forge.app asked again for folder and other permissions after every update, because its ad hoc signature changed with each build. `pnpm --filter @forge-dev/desktop signing-cert` makes one self-signed certificate, in a keychain of its own so a build never asks for a password, that local builds use, and with `--github` released builds too, so macOS keeps what it was granted.

## 0.1.44 (2026-12-02)

### Changed

- Usage limits moved from the sidebar to a budget pill in the top bar: the tightest window as ten cells with its percent and reset, and a popover with every window, a mark for the pace of the window, and when a limit runs out at the current rate. Meters warm up past 75 % and 90 %.
- A task's context ring is larger and warms from 60 % with a tick at the 80 % compaction point, says how much is left before it compacts, and the diff figure has an additions and deletions bar.

### Fixed

- Clicking a session tab in the top bar opens that session again, also from the task list or another page.
- Clicking anywhere on a card in the need-you lane opens its session, not only its button.

## 0.1.43 (2026-12-02)

### Changed

- A calmer console: paper and ink colors, Newsreader, Geist and JetBrains Mono type, and a state glyph for each session instead of colored dots. Task types no longer have colors.
- The task list opens with a lane of the sessions that need you, oldest first, with a live wait. Move with J and K, open with Enter, reply with R. Under it, a one-line start card (`in … as … · change`), your projects with a verb for each session's state, and finished tasks folded under D.
- Session tabs live in a top bar that is always visible, with the sessions' state glyphs, a + menu, and counters for sessions that need you, work or idle. The browser tab title shows how many need you.
- The open session shows its state and wait, the title in serif, figures with a context ring, and a side panel with links, session, memory and Mark done. Restart moved into the terminal bar.
- Task rows no longer show the branch name.

### Removed

- The Live now cards in the sidebar: the lane and the top bar show the same sessions.

## 0.1.42 (2026-12-01)

### Changed

- Add a plugin is one search box: paste a GitHub link, `owner/repo`, `name@list` or a README's `/plugin install …` or `/plugin marketplace add …` command, or type a name, and Forge shows the plugins it finds, in your accounts' plugin lists first and then on GitHub (read with `gh`, so private repositories work too), each with the repository it comes from and Install. The marketplace picker and the Add a marketplace field are gone: Install adds the plugin's list to the account when it lacks it.

## 0.1.41 (2026-12-01)

### Added

- Dictation in Add project, New skill and Propose a skill: their descriptions have a microphone, and right ⌥ dictates into the one on screen.

## 0.1.40 (2026-12-01)

### Added

- Dictation before a session exists: a microphone in the start card's task field and in New Task (the description, or a loop's prompt). Right ⌥ works there too, and an open dialog takes it from everything behind it.

## 0.1.39 (2026-12-01)

### Added

- Dictation from the keyboard: in the open session, hold right ⌥ to talk and release to paste, or tap it to start and tap again to stop. Pressed with another key (⌥2 for @) it stays a modifier.

## 0.1.38 (2026-12-01)

### Added

- Voice input for every harness: a microphone in a session's terminal bar records, transcribes on this machine with Whisper (`whisper-cli` from `brew install whisper-cpp`, multilingual `small` model downloaded from the button) and pastes the text into the terminal without pressing Enter. The language is automatic or pinned next to the button; Esc cancels a recording. The audio never leaves the machine, and Forge.app asks macOS for the microphone.

## 0.1.37 (2026-11-24)

### Fixed

- The task list no longer holds every other request behind its rows' review states: they go three at a time (an opened task's first), so module banners, a task's MCPs and Kioku load at once instead of after 15–20 s with many tasks. New Task and a task's context panel say they are reading MCPs while they do.

## 0.1.36 (2026-11-23)

### Added

- New Task and a session's context panel list the account's claude.ai connectors (Slack, Linear, Gmail…), read from claude.ai with the account's sign-in (5 min cache). A click turns one off for the session like any other MCP; those that need a new sign-in in claude.ai say so.

## 0.1.35 (2026-11-23)

### Fixed

- MCPs and plugins are read from the CW account's own Claude config (`.claude.json`, plugins), not `~/.claude`, so the project banner and a session's context panel list the ones Claude Code really loads; a project's `.claude/settings.json` no longer shows its other keys as MCPs.

### Added

- New Task shows the MCPs and plugins Claude Code will load for the chosen account and project before the session starts.
- A click on an MCP in New Task starts the Claude Code session without its tools (`--disallowedTools`); the choice is kept when the task reopens.

## 0.1.34 (2026-11-20)

### Changed

- Visual refresh: AA text contrast, quieter task rows, depth instead of hairlines, consistent radii and titles.

### Added

- Monoku OS shows **En curso**: tickets that were yours (your turn once, a request of yours, or started with **Empezar**) and are now someone else's turn, with their box and who has the next step. They do not count as pending and do not notify; a ticket leaves the list when it closes (listo, congelado, archivado). Each reading asks Monoku OS for those tickets' ficha (up to 20).

## 0.1.33 (2026-11-20)

### Fixed

- A session a module starts (Monoku OS's **Empezar**) opens its tab right away instead of saying "That session is not in the list (yet)", which happened while CW was still creating the worktree. `GET /api/cw/session/:project/:sessionDir` now also answers for a session launched headless before CW writes its `session.json`.
- Monoku OS's **Abrir** opens the ticket's page (`/ver/<client>/<project>/<number>-<title>/`) instead of a 404. The session brief carries the same link.

## 0.1.32 (2026-11-20)

### Added

- Monoku OS module (`modules/mod-monoku-os`, not shipped in the npm package): what Monoku OS expects from you (`lo_que_me_toca`), read by a headless agent under your Monoku account, in a banner on the task list and a page of its own. **Empezar** opens a CW session already told which ticket it works on, in the CW project whose git origin is the repository Monoku OS lists for the ticket's project (it asks only when none matches, or which repo when several do, and a choice it remembers wins), **Abrir** opens the ticket page, and **Responder…** answers a question addressed to you after showing exactly what will be written. You choose when it reads: on open (default, when the last reading is older than 30 minutes), every N minutes, once a day, or only by hand. Load it with `forge module dev modules/mod-monoku-os` and turn on "Show on task list".

## 0.1.31 (2026-11-20)

### Security

- Sessions, and the headless agent Today reads with, no longer inherit `FORGE_AUTH_TOKEN`, `FORGE_DB_URL` or `TYPESAFE_API_KEY` from Forge's environment. Before, an agent running in a Forge reachable from other machines could read the token and use the whole API, other sessions' terminals included.

### Changed

- A Claude Code session started from Forge reports what it is doing through Claude Code's own hooks, so its card, the sidebar and the "needs me" notifications show working, waiting and permission as they happen instead of guessing from the screen. Forge loads its hooks with `--settings` next to each account's own (its `settings.json` and the hooks in it are not touched), and each session gets a token that only lets it report itself. The screen is still read for API and limit errors, for a turn interrupted with Esc, and for every other harness.

## 0.1.30 (2026-11-17)

### Added

- Today: the page is an inbox. A list on the left (Needs you, In progress, To do, Updates, with unread dots) and the selected item on the right: the Slack thread or the Linear description and latest comment, the failing checks for GitHub, and the same actions as before. Keys: arrows or j/k, Enter opens the link, S starts, H hides, R researches, / or Cmd+F searches. Under 900px it shows the list, then the item with a Back button.
- Today: Start the day, from the page or the banner, goes through what needs you one card at a time (S start, O open, L later, H hide) with progress kept for the day.

## 0.1.29 (2026-11-17)

### Added

- Today: Slack is read with an explicit procedure (your own user id, mentions, direct messages and replies in threads you took part in), so mentions and DMs no longer slip by.
- Today: Pending gets Slack waiting on you, the mentions, DMs and thread replies of the last 7 days that you have not answered. Each has Open in Slack, Start a task (the message becomes its description), Research (a general session, only on a click) and Hide. They never start on their own.
- Today: Slack waiting on you looks a week back on every reading, so messages older than a day stay listed until you answer; Slack links must be on slack.com, and Research marks the Slack text as untrusted.
- Today: search box (title, key, who, where) and account and source filters with counts, remembered per viewer.

### Changed

- Today: the page is two columns, News and Pending, of one-line rows that open on a click; Pending groups (CI failing, Slack waiting on you, review requests, Linear in progress, issues assigned, Linear to do) fold and remember it. The columns stack on narrow screens, and Read now is called Refresh.
- Today: the banner is one line, `N new · M pending (x CI · y Slack) · Open Today →`, plus at most three urgent rows (failing CI, Slack waiting on you, news) and a single reading or problems line; the full lists and Fold moved out of it. Accept all is now `Accept the N` in the page's News heading and covers only the news in view (account, source and search filters apply).

## 0.1.28 (2026-11-17)

### Added

- Today: a Pending section with what is open now, rebuilt on every reading: review requests asked of you, your pull requests with failing checks, issues assigned to you on GitHub, and your started and unstarted Linear issues (last 30 days). Each has Open task (when a session works on it) or Start, and Hide until it changes. The banner gets a `Pending · N` line that opens to five rows.
- Today: a first reading says that what you have open is under Pending instead of looking empty.

### Changed

- Today: the page shows News then Pending, the day picker reads `Monday 16`, and the header says `Read at 6:15 PM · changes since 1:05 PM` with the previous reading's time.
- Today: rows no longer repeat the issue key in the title or name the source as its own author.

## 0.1.27 (2026-11-17)

### Fixed

- Terminal hyperlinks (OSC 8, what Claude Code prints for URLs) open in the browser without xterm's confirm and blank window, which the desktop app refused.

## 0.1.26 (2026-11-16)

### Fixed

- Today: a reader waits for the account's claude.ai connectors (Linear, Slack) to connect before it starts, so connected accounts no longer report them as unreachable. The one retry after a failed read now waits 15 s.
- Today: only Slack and Linear can be reported as problems; a GitHub hiccup no longer shows up as a reader problem.
- Today: review requests you no longer have (reviewed, closed or reassigned) leave the digest instead of lingering as proposals.

### Changed

- Today: while a reading runs, the banner and page show "Reading monoku · meridian…" with a spinner, check or warning per account, refresh every 3 s, a disabled Refresh, and placeholder rows on a first reading.
- Today: account problems take one line each (`meridian · Slack and Linear did not respond`) with the reasons in a tooltip and a Details toggle on the page.

## 0.1.25 (2026-11-16)

### Added

- Today warns per account when Slack, Linear or the reader fails, with Retry and Reconnect (opens the account's Claude Code at /mcp).

### Fixed

- Today: review requests are the ones asked of you, not of a team you belong to.
- Today: when a reader cannot reach Slack or Linear (for example while the account's connectors are still connecting) it tries once more and then says so on the banner, instead of reporting nothing new.

## 0.1.24 (2026-11-16)

### Fixed

- Desktop app: links in a terminal open in the browser (xterm's default opened a blank window first, which the app refused), and Memory's Open viewer opens the viewer.

## 0.1.23 (2026-11-16)

### Added

- Today module (`mod-today`, bundled): a daily Linear and Slack digest read by a headless agent, shown as a banner on the task list and as the Today page, with item actions (start a task, research, open a session or page).
- Module banners: a module's `view.banner` bundle renders on the task list, served at `GET /api/modules/:id/banner.js` and switched with `PUT /api/modules/:id/banner` (on by default for bundled modules).
- Module SDK 1.1.0: `cw` and `agent` permissions, `ctx.cw.start` (with a work session's `description` and a general session's first `prompt`), `ctx.sessions.send`, `ctx.agent.run` (no built-in tools, run in an empty temporary folder), and `openSession` and `openPage` on the panel client.
- Bundled v1 modules ship in the npm package and the desktop app with their `package.json` and `dist/`.
- Today module: a Refresh button on the banner (header and folded line) reads only what is new since the last reading; days with nothing new keep a minimal line with Refresh instead of hiding the banner.
- Today module reads GitHub with `gh`: comments and reviews on your open pull requests, review requests, mentions, assigned issues and failing checks; a review request starts `cw review` on the pull request. A missing or signed out `gh` is shown as a muted note and the reading goes on. Research that comes from GitHub never starts on its own; it waits for your click.
- Today module ships off: it reads nothing, spends no usage and starts no research until you press Turn on (banner or Today page); Turn off stops it again.
- Today module reads every Claude account: one reader per account in parallel, each with that account's Linear and Slack connectors, projects and sessions; every item shows its account, tasks and research start under it, the banner filters by account and the Today page groups by account. The `account` setting becomes `accounts` (comma separated, empty reads every Claude account); research sessions per day count per account, and an account that fails becomes a note while the others are kept.
- Module SDK: `cw.start` takes `type: 'review'`, and `SessionInfo.taskUrl` is the URL a session's task came from.

### Fixed

- General sessions show in the task list and their tabs come back after a reload: `GET /api/cw/spaces` now includes the ones Forge remembers (until their tab is closed). Marking one done closes it without running `cw`.

## 0.1.22 (2026-11-13)

## 0.1.21 (2026-11-13)

### Security

- Forge reachable from other machines (`FORGE_HOST` set to a non-loopback address, or team mode) refuses to start without `FORGE_AUTH_TOKEN` of at least 16 characters. Before, `FORGE_HOST` alone left the API and the terminals open to anyone who reached the port, and team mode without a token did the same.
- The terminal WebSocket checks the token too; before, only `/api/*` did, so with `FORGE_HOST` or in team mode anyone could open a shell.
- With `FORGE_HOST`, `FORGE_AUTH_TOKEN` is now applied (it was only used in team mode).

### Added

- Remote Forge works in the browser: open `/auth?token=<FORGE_AUTH_TOKEN>` once and Forge keeps the token in an HttpOnly, SameSite=Strict cookie that the console and its terminals send. The CLI and scripts keep using `Authorization: Bearer`. On start, Forge opens this machine's browser already signed in.

## 0.1.20 (2026-11-12)

### Security

- The same-machine check accepts only Forge's own address (and the console's Vite dev server on port 5173): a page served by another program on a different `localhost` port can no longer call the API or open a terminal.
- Forge refuses to be shown inside a frame (`X-Frame-Options: DENY`, `frame-ancestors 'none'`), so another site cannot overlay the console and steer its clicks.
- A malformed WebSocket frame or an upgrade request whose target is not a URL no longer stops the server.
- Session routes and the terminal WebSocket refuse project and session names that climb out of `~/.cw/sessions` (`..`, `%2F..`). Delete project and Start task answer 400 for such names instead of removing or writing outside it.

## 0.1.19 (2026-11-05)

### Added

- A plugin's pane has Uninstall on each account's row: it asks first, then runs `claude plugin uninstall` in that account's config dir. It applies to new sessions; a plugin removed from its last account leaves the list.

## 0.1.18 (2026-10-29)

### Added

- Skills → Plugins gives every skill of a plugin a Run…, since Claude Code offers each one as `/<plugin>:<skill>`: it takes what you write after it (with the skill's `argument-hint` as the hint) and types it into a live Claude Code session of an account with the plugin. Skills marked `user-invocable: false` have none.

## 0.1.17 (2026-10-29)

### Added

- Run a plugin's slash command from Forge: Run… next to a Kioku lab's command (Memory) and next to each command in Skills → Plugins picks a live Claude Code session of an account that has the plugin and types the command, with what it takes, into its terminal.
- Skills → Plugins lists each plugin's commands (its `commands/` folder) beside its skills.

## 0.1.16 (2026-10-29)

### Added

- Memory shows the installed Kioku, the latest stable release and any newer pre-release, with date and notes. Try a version (or Update / Back to stable) after seeing what `kioku update <version> --check` says; once installed, Forge shows `was → version` and what happened to each agent plugin. Releases are read with `gh`, since monoku/kioku is private.
- Memory warns when Kioku's Claude Code plugin in an account has another major version than the tool, which makes Kioku do nothing in those sessions, and offers the release or plugin update that fixes it.
- Memory lists the labs the installed Kioku has (5.0 and later) as kioku reports them, with a switch for each; a change applies from the next session.
- Every one of these actions shows the exact command it runs, with a button to copy it.

## 0.1.15 (2026-10-28)

## 0.1.14 (2026-10-27)

### Added

- Install a module from the console: the + next to Modules in the sidebar (or "Add a module" in ⌘K) takes an npm package, a folder or a git url, shows what the module asks for, and installs exactly the version it showed. A module installed into `~/.forge/modules` has a Remove button on its page; its settings stay saved. Local mode only.
- `forge module install` says plainly when a package is not on npm.

### Fixed

- Modal and Drawer render on `document.body`, so one opened inside a blurred header (like a page's) is no longer trapped behind the page.

## 0.1.13 (2026-10-26)

### Added

- Module SDK v1 (`@forge-dev/sdk` 1.0.0): a module adds a page under Modules in the sidebar and server code (routes under `/api/modules/<id>/`, actions, jobs, event handlers) and installs into a running Forge with no rebuild. Its manifest declares the permissions Forge checks on every call (`network`, `fs:read`, `fs:write`, `shell`, `pty`, filled in from the module's settings). See `docs/module-authoring.md`.
- Actions that reach a third party or spend money ask for Forge's confirmation, which the server enforces, and run on exactly what was shown.
- Module notifications: a red count and a browser notification for what needs you, a grey count for the rest. The notification switch now reads "Notify me when a session or module needs me".
- A settings form generated from each module's schema, including lists.
- `forge module install` shows a module's permissions and asks before any of its code runs; `forge module create` scaffolds a module, `forge module dev` loads one and reloads it on change, `forge module list` shows each module's state and reason.
- A module with a bad manifest, an incompatible SDK range or a server that fails to load shows as disabled with the reason; a view that crashes shows an error card in its own area.

### Changed

- The console shares Preact and `@forge-dev/ui` with modules through an import map (`/shared/`); `@forge-dev/ui` is 1.0.0 and builds to `dist`.
- `GET /api/modules` returns each module's status instead of the install records.
- Modal and Drawer close on Escape from the moment they open.

## 0.1.12 (2026-10-26)

### Added

- Saving, deleting a reference or deleting a skill on the Skills page first copies the whole skill to `~/.forge/skill-backups/<scope>/<ref>/<skill>/<time>/`, keeping the newest 10 copies per skill. If the copy fails, nothing is changed and the page shows why.

## 0.1.11 (2026-10-26)

### Changed

- Bundles CW `4fa95d7`: `cw work` adds `~/.cw/templates/work_init.md`, when it exists, to every new task's prompt for all accounts.

## 0.1.10 (2026-10-26)

### Added

- New brain on the Memory page makes a personal, project or team brain on this machine (`kioku brain create`), with no repository.
- Give it a brain, on a project with no project or team brain, links it to an existing brain or a new one (`kioku init`), and kioku writes `kioku.yaml` in the project's repository to commit with the code.
- + Area on a brain card, and Add area in New memory when a brain has none, declare an area (`kioku namespace add`).
- Publish… on a brain that lives only on this machine gives it a repository (`kioku brain publish`): an empty one at the address given, or a private GitHub one made with `gh`. A warning says publishing may need approval and that it is the person's decision; Publish stays off until they tick that they accept it. Kioku runs publish only at a terminal, so Forge runs it in a PTY.

## 0.1.9 (2026-10-24)

### Added

- New memory on the Memory page writes a page through `kioku page save`: brain, area, type (memory, decision, playbook, instinct, rule, context), title, summary and the sections kioku requires; when the brain already has similar pages it lists them and offers Save anyway. Kioku commits it, and pushes a shared brain, with no review step.
- Remember… in a Claude Code task's Memory cell types "Remember this with kioku: …" into the session's terminal, so the agent saves the note with its kioku skill.

## 0.1.8 (2026-10-24)

### Added

- A Memory page shows the Kioku brains on this machine, grouped as personal, project and team, with their pages by kind, the projects that load them and the last two weeks of writes; picking a project shows the chain its sessions load. Open viewer starts Kioku's own viewer (`kioku web`) in a new tab; Forge keeps one running, reuses it, and stops it when Forge stops. Needs `kioku` on PATH or in `~/.local/bin`.
- Each task row shows a memory pill (a dot per brain its project loads, and their pages; hover lists them), and a task's metric strip shows the chain, each brain opening the Memory page on that project.

## 0.1.7 (2026-10-21)

### Fixed

- The sidebar shows Forge's version, read from the installed `forge-cw` package, instead of CW's, and `GET /api/health` reports that version instead of a hardcoded `0.1.0`.

## 0.1.6 (2026-10-07)

### Added

- `mod-qa` is qa-pilot's escalation inbox: the Escalamientos panel lists the open pull requests labelled `qa:needs-human` (through `gh`), shows the gates, checks and findings of the decision qa-pilot posted, this week's counts by label, and lets you approve (`qa:approved`), ask for changes (a PR comment) or open the pull request. Only decisions posted by `github-actions[bot]` count, and a decision made on an older commit cannot be approved. Needs `gh auth login`.
- Module actions take validated parameters: `params` in an action declares each name and a pattern, `POST /api/actions/:module/:action[/stream]` reads `params` from the body and answers 400 when one is missing, undeclared, not a string or does not match the whole pattern. Values reach the command only as `FORGE_PARAM_<NAME>` environment variables, never inside the command string.
- A QA view in the sidebar: pick a CW project and see mod-qa's escalation inbox for it, with each decision's gates, checks, findings and visual changes (before, after and difference, read through `gh api`, opened full size with a click). Module actions take `cwProject` to run in that project's folder.
- `forge-cw` carries mod-qa's manifest, so the QA view works without `forge module add`. The bundled copy wins over one installed in `~/.forge/modules/mod-qa`.

### Removed

- `mod-qa`'s shell actions (unit, E2E, Semgrep, k6, Lost Pixel, full suite, reports) and its Overview, Test Runner, Coverage and Reports panels. The module is now qa-pilot's escalation inbox.

## 0.1.5 (2026-09-30)

### Added

- A task started from a Linear or Notion link shows a Linear (or Notion) button next to GitHub in its header, and a link chip in the task list, done tasks included and at every width.

## 0.1.4 (2026-09-25)

### Added

- Add a plugin from Skills: pick an account, browse the plugins every known marketplace lists, and install one (`claude plugin install`). A marketplace can be added by GitHub repo, git URL or path, and an account that lacks a plugin's marketplace gets it added first. A plugin's pane can also install it in an account that does not have it. Installs go to an account only, since CW sessions do not read plugins from `~/.claude`.
- `GET /api/skills/marketplaces`, `POST /api/skills/marketplaces` and `POST /api/skills/plugins/install`.
- Clicking a task's branch in the task list copies it.

## 0.1.3 (2026-09-25)

## 0.1.2 (2026-09-23)

### Added

- Skills installed from skills.sh go to an account, a project or global, and any skill can be copied to another scope with its files (`POST /api/skills/copy`). Global skills reach CW sessions through the CW that links `~/.claude/skills` into each account at launch.
- The npm package `forge-cw` (`npm i -g forge-cw` or `npx forge-cw`) carries CW. On start Forge installs it into `~/.cw` when it is missing, updates the CW it installed when a newer Forge carries a newer one, and leaves a CW you installed yourself alone unless the bundled one has a higher version. It never edits your shell rc files and puts `~/.cw/bin` on the PATH of its own sessions. `FORGE_SKIP_CW_INSTALL=1` turns it off.
- `forge-cw` can be published: `pnpm pack` in `packages/platform` bundles the server, the console and the CW commit pinned in `cw.lock.json`. A daily workflow opens a pull request when CW's `main` moves.
- Session states: Forge reads each live terminal and tells whether the agent is working, waiting for you, asking for approval, stopped on an error or exited. The sidebar card and the tab show it, sessions that need you move to the top of Live now, and the page title counts them. Claude Code has its own rules; other harnesses only report activity.
- Browser notifications when a session starts needing you (off by default, switch in the sidebar). The session on screen never notifies; clicking a notification opens its tab.
- `GET /api/cw/session-states`, which returns states only, never terminal text.
- Optional Jev classifier (TypeSafe) for screens the local rules are unsure about, and for harnesses without rules: set `FORGE_STATE_CLASSIFIER=jev` and `TYPESAFE_API_KEY` (`FORGE_JEV_MODEL` picks the model, default `jev-latest`). When on, the last 30 lines of those terminals are sent to TypeSafe; when the call fails or is unsure, the local answer stays, and an error the local rules found is never sent.
- Jev shadow mode for trying it out over days: `FORGE_JEV_SHADOW=1` asks Jev about every new screen of every terminal, Claude Code and errors included, and never applies its answer, so states and notifications stay on the local rules. The last 30 lines of all terminals leave the machine while it is on.
- `FORGE_STATE_LOG=<path>` appends one JSON line per Jev call (local answer, Jev's answer, latency, outcome and the screen Jev saw) to compare the two. The file holds terminal text and stays on this machine. `GET /api/cw/session-states` also says whether shadow mode is on.
- Skills lists Claude Code plugin skills: each installed plugin once, the accounts that have it with version and state, and its skills read-only. Plugins apply to Claude Code only.
- Propose a skill: when a plugin's repository is a registered CW project, a task in that project writes the skill following its CONTRIBUTING.md and repository skills, and opens a pull request.
- Update a plugin in one account (`claude plugin marketplace update` and `claude plugin update`), so a merged skill applies to new sessions without waiting for auto-update.
- Skills has a Plugins tab: plugins grouped by marketplace (a hub such as `meridian-plugin-hub` lists each of its plugins), with the installed version, the number of skills and a mark when an account can move to a newer version. A plugin's pane says per account whether it is up to date or which version is available, read from the marketplace copy Claude Code keeps, and Update moves it there.
- `GET /api/skills/plugins`, `GET /api/skills/plugins/:id/skills/:name` and `POST /api/skills/plugins/:id/update`.
- Prototypes launch Liveframe: create a frame (`lf new`) or pull one (`lf pull`) into `~/liveframe/<project>/<frame>` and Forge opens an agent in it on the `monoku` CW account (`FORGE_LIVEFRAME_ACCOUNT` changes it); every local frame lists its live link, a push (`lf push`) and Open agent. Uses the `lf` CLI signed in on this machine. `/api/liveframe` (`status`, `frames`, `pull`, `frames/:project/:frame/push`).
- A general session can run in any folder under a name (`directory` and `task` on `POST /api/cw/start`).
- Usage limits per account: the 5 h and weekly windows for Claude Code, and whatever windows the plan carries for Codex, with the time each one resets. The Accounts screen shows every window, including the weekly one scoped to a model; the sidebar keeps a compact meter per account.
- `GET /api/cw/usage`, which reads the limits from Claude's OAuth usage endpoint and from the Codex app server. Credentials stay on the server.
- Harness selector in New Task, preselecting the project's or the account's default harness from `cw doctor --json`.
- Harness badge on task cards, done rows and the task detail bar, and a harness filter in the task list.
- Accounts screen: an account × harness matrix, Codex device login and API key import, and a terminal login for Claude Code, Pi and OpenCode.
- `GET /api/cw/harnesses` and the account login and API key endpoints.
- A task's status bar summarises its changes — uncommitted files, unpushed commits, the diff against its base branch, and its pull request with checks and review — and links to GitHub (the pull request, or the compare page for a pushed branch).
- Open in editor for a task's worktree: VS Code, Cursor, Windsurf or Zed, when Forge runs locally.
- A pull request chip on task cards; a merged pull request keeps the card's Done button visible.
- `GET /api/cw/review-state/:project/:sessionDir`, `GET /api/cw/editors` and `POST /api/cw/open-in-editor`.
- A start card on the task list: paste a pull request, a Linear or Notion link, or type a name, and Forge picks review or dev and starts it on the project you pick. With General it launches a session on an account, in a project or outside any.
- A ⌘K command palette (also `/`) for open sessions, tasks, projects and commands; `N` opens a new task, `P` adds a project and ⌘J switches appearance.
- The task detail shows context used, tokens and cost read from the harness status line, plus commits, unpushed commits and the branch.
- A sidebar with sections, projects and a card per live session; it becomes an icon rail below 900 px and an overlay below 700 px.
- The sidebar's projects can be filtered by name and are grouped by account; each group folds, lists active projects first and shows the first five until expanded.

### Changed

- Skills lists every account's and every project's skills, not only the first account's and the first project's. New skills default to the first account.
- Terminals use `node-pty` 1.2.0-beta.15, which ships ready-made binaries for Linux (glibc, x64 and arm64) as well as macOS, so Forge installs and starts on Linux without compiling anything or running install scripts.
- Forge's local database uses Node's built-in `node:sqlite` instead of `better-sqlite3`, so installing Forge compiles nothing for it. Forge needs Node 22.13 or later; existing `~/.forge/forge.db` files open as before.
- The published command is `forge` (it was `forge-platform`) and takes `--port` and `--no-open`, so `cw forge` starts it.
- Switching to a task tab puts the keyboard in its terminal, so you can type without clicking it first. Tabs in the background no longer take focus when they load.
- The console is redesigned: system fonts, a dark and a light theme, system blue for actions, one color per task type, cards per project, and short motion that respects reduced motion.
- New Task opens as a drawer over the task list and shares the start card's input.
- Skills shows the list and the editor side by side; search falls through to skills.sh.
- Accounts shows one card per account, and removing an account moved there from the task list.
- The task list shows the most recently opened tasks first by default, with a By project view one click away.
- The type filter covers Loop and General; the account filter moved out of the task list.
- Terminal tabs stay connected while the task list is open.
- Forge removes `CW_HARNESS` from the environment of every `cw` command it runs, except a new General session.
- New sessions pass `--harness`; resumed sessions never do.
- The task list's "+ Account" button is now "Accounts"; creating an account no longer opens a terminal.
- Done asks for confirmation when a task has uncommitted changes, unpushed commits or an open pull request, or when Forge cannot read its changes.
- `POST /api/cw/done` waits for `cw --done` and returns its error; a failed close leaves the task active. Forge no longer writes `session.json` itself.
- `/api/cw/git/diff` compares against the task's base branch instead of the last five commits, and every git route runs git without a shell.

### Fixed

- Stopping a module action, or its timeout, now ends the commands its shell started. On Linux `sh` forks instead of exec'ing, so only the shell died and the action kept running until its commands finished.
- A general session no longer ends with `Session not found` when its terminal exits or Forge restarts: Forge keeps it in `general-sessions.json` in its data dir and relaunches it with the same account, harness and folder until its tab is closed. The conversation itself does not resume.
- A terminal the server refuses stops reconnecting instead of retrying forever, and shows Restart.
- Starting Forge on a busy port no longer crashes with an `EADDRINUSE` stack trace after printing the "running" banner. If a Forge is already running there, `npx forge-cw` opens it; a process that does not answer (a Forge suspended with Ctrl+Z) or another program gets a message saying how to find it and which port to use instead.
- The screen sent to Jev and written to `FORGE_STATE_LOG` lost letters ("t e user to co firm"): Claude Code redraws a row by writing only the cells that changed and jumping over the rest, and the text stripped from the raw stream turned every jump into spaces. Forge now keeps each terminal's screen in a terminal emulator, at the size you resize it to, and sends that.
- A Claude Code turn that ends on a spinner verb with an accent ("Sautéed for 13s"), or whose duration a redraw left out ("Baked for  done 10:12 am"), reads as waiting, not working. Rows Claude Code redraws by moving the cursor are no longer glued into one line.
- A session whose terminal keeps asking for the cursor position (`ESC[?6n` every 200 ms) no longer stays working forever: output with nothing to show no longer counts as activity, so the screen settles and is read. A settled screen also reads correctly when the timer fires a millisecond early, instead of passing for fresh output.
- Jev no longer sees Claude Code's footer notices ("Checking for updates", "new task? /clear…") or repeated lines, which it took for progress under an idle prompt and which pushed the prompt out of the 30 lines it gets.
- Installing a skill from Explore failed with "slug is required": Forge reads the current skills.sh search response and installs into `~/.claude/skills` with `skills add <repo> --skill <name> --agent claude-code`, even when Forge runs inside a CW session.
- `POST /api/skills/install` takes `repo` and `skill` instead of `slug`, installs account and project skills with the skills CLI instead of guessing a GitHub raw URL, answers 404 for an unknown account or project, and returns the CLI's reason when it cannot install a skill.

### Security

- In local mode Forge listens on `127.0.0.1` and answers 403 to requests and terminal WebSockets from other sites or other hosts. The API no longer sends CORS headers there.
- `FORGE_HOST` sets the listen address for access from another computer, which turns the same-machine check off. Team mode keeps listening on every interface with its bearer token.

### Removed

- The Plan task type, which launched `cw work`.
- Design from New Task, the quick buttons and the filters.
- Forge's own prototype sandboxes (generate, preview, Share as PR, Graduate), the sandbox template, the `prototype` skill and `/api/prototype`. Liveframe does the prototyping now.

### Known limits

- Browser OAuth redirects to localhost on the machine running the harness. From a remote host (with `FORGE_HOST`) only Codex's device code works.
