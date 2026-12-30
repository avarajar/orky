# Orky redesign: Project home

Approved by the person on 2026-12-30 after using a throwaway trial of it on their own sessions. This replaces the Aurora+ look and the task-list layout. The mockup is `docs/design/visions/redesign-v3/project-home-2/`.

## Why

The task list puts every session in one long page and the look competes with the content. People want to know what waits on them, answer it, and move between sessions without hunting.

## Goals

- One calm layout: sidebar of projects, a centre, an optional right pane, a bar of open sessions at the bottom.
- What waits on you comes first and can be answered in place.
- Every feature Orky has today stays reachable. Nothing is dropped silently.
- The same look on the desktop console, today's pages, the phone, the website and the README.

## Non-goals

- Projects without git. They need CW and session lifetime changes and get their own pull request.
- Agents reading a project's brief, decisions or material on their own.
- New behaviour on the phone. It takes the new look and keeps its flows.

## Approaches considered

1. Restyle today's layout with new tokens. Cheap, but the task list stays the centre and the main complaint with it.
2. Conversations as the centre (the Claude and Codex apps). Familiar, but projects become a filter.
3. **Project home (chosen).** Projects hold their sessions, home shows what waits, sessions read as conversations.

Build: port the trial to Preact on the console's existing stores, hooks and config helpers. The trial's code is not kept.

## Look

- System font, neutral greys, real depth: a sidebar behind raised sheets, one floating composer, one floating bar. Night and Day.
- Colour carries meaning only. Green runs or is fine, amber from 80 % and for questions, red from 90 % and for errors. Kinds and projects keep one hue each; everything else is neutral.
- Kinds: Dev blue, Review purple, General teal, Loop amber, each with its own icon.
- Motion is short and quiet, off with reduced motion.

## Layout

- **Sidebar**: Home, All sessions, projects with a name filter and an account filter. The open project shows its sessions in place. Limits, Pages and theme sit at the foot. Pages appear in the sidebar only while you are on one.
- **Home**: the oldest session that waits is a card you can answer; the rest stack behind it. Then new comments on tickets, what is working, where you left off.
- **Project**: goal, brief, decisions and material beside its sessions, pull requests and account.
- **Session**: the conversation in the centre for Claude Code; the agent's own screen for other harnesses. The right pane has Changes, Terminal, Updates and Session.
- **All sessions**: filters by state, project, account, kind and agent; group and sort.
- **Bar**: sessions you opened, like tabs, then those that need you, then Next. Taking one off never stops it. Centred in the window.
- **Pages**: Accounts, Agents, Skills, Prototypes, QA, Memory, Infra, Phone and modules keep their content and take the new look.

## Decisions by the person

- The centre is the chat. **Terminal is a plain shell** in the session's folder. The agent's own screen appears only when the chat cannot answer.
- Pages stay behind a menu, not in the sidebar.
- New sessions **skip permission prompts by default, without a switch**, wherever the harness supports it. The composer says "Runs without asking".
- Creating a session shows kind, base branch, start instructions, agent, model, MCPs and, for a loop, how often.
- Project settings and a More menu (three dots or right click) hold repository and folder copy, account move, base branch, instructions and removal. Sessions get Mark as done there too.
- Shortcuts keep today's meaning: ⌘←/→, ⌘1–9, ⌘W, ⌘L, ⌘J, ⌘K, N, P. M opens Pages. Hold Option to see keys in place.

## Our calls

- The phone keeps permission prompts on. Its gateway refuses to skip them on purpose, and a lost phone should not start an unattended agent.
- Modules' `ctx.cw.start` keeps its current default, since a module is not the person.
- Goal, brief, decisions and material move from the browser to the data folder, so they survive another browser. Images are kept as files beside them.
- Removing a project is blocked while one of its agents runs, and deleting its folder asks for its name.
- `New task` goes away as a drawer; its Workflow field moves to the composer's Dev options.
- Module views keep working: the old token names stay as aliases of the new ones.

## Server additions

All sit behind the origin guard and the token, in local mode only, and are not on the phone's allowlist.

- `GET /api/cw/repositories`: each project's `origin` as an https link, credentials stripped.
- `WS /ws/shell/:project/:sessionDir`: a login shell in the session's folder, killed when the session is done and after the terminal idle limit.
- `GET|PUT /api/cw/project-pages/:project` and `POST|GET|DELETE …/images`: goal, brief, decisions, notes, links and images.

## Risks

- Losing a feature in the move. An inventory of today's controls is checked off before the pull request.
- Module views depend on tokens and `@forge-dev/ui`. Rady, Today, Monoku OS and Next release are opened in both themes.
- Merging to `main` publishes a release, so the merge is the person's.
