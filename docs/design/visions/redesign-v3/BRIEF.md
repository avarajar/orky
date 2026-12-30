# Redesign v3: shared brief for the three proposals

Orky is a local dashboard for coding-agent sessions used by one developer: a dozen projects, dozens of sessions, 1 to 6 live.

## What is wrong today
- Home is a list of large cards, nearly all idle. The need-you lane takes a quarter of the window even when empty.
- Moving between sessions means going back to the list or using top tabs. Two sessions are never visible together.
- A session is a raw terminal with a large header above it. Reading what the agent said is hard.
- Fourteen destinations of equal weight fill the sidebar, and projects end up below the fold.
- A project must be a git repository, so work that starts as an idea, a design or a pile of links has nowhere to live.

## What every proposal must show, clickable
1. Start: Orky just opened, with what needs you, what is running and the way to start something.
2. Session s1 (Claude Code, waiting for permission): a readable conversation, answering the permission, the changes (diff), and the real terminal one key away.
3. Session s5 (Codex): no transcript exists, so the terminal is the centre and the layout still holds.
4. Project field-notes, without git: brief, material (links, captures, notes, files), decisions and conversations. Adding material works by typing or pasting a link, dropping or pasting an image and writing a note. Each item says whether the agent could read it.
5. New project: only a name is required. Repository is one optional choice among idea, folder and repository. The empty project is the real page with prompts in place, not an illustration.
6. Link a repository to field-notes: create new or use existing, with a checklist of what is carried over. Afterwards nothing moves; branch, changes and pull request controls appear.
7. Old sessions: how the other 50 or so are found, and archived in bulk.
8. The other pages (data.js `pages` and `modules`): reachable, and one of them (Accounts, with limits) drawn inside the new layout.
9. Usage limits always visible, quietly.

## Rules
- One kind of project. A repository is an attribute, never a second type of project.
- States: permission, question, error, finished and unread, working, idle. Shape and colour, never colour alone.
- Every state change in the mockup is simulated in the page. Nothing calls a server.
- Night and Day, from `shared/tokens.css`. 1440x900 first, and usable at 1024 and at 390 wide.
- Full keyboard use, visible focus, reduced motion respected.
- Copy in English, sentence case, plain words. Only invented data from `shared/data.js`.
