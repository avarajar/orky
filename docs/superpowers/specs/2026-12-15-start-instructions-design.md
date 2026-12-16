# Start instructions per account and project

## Intent

Every `cw work` session starts with a prompt CW builds in layers: CW's fixed steps (worktree in `.tasks/`, `TASK_NOTES.md`, `SHARED_CONTEXT.md`, project rules in `.claude/rules/`, `/simplify`), then `~/.cw/templates/work_init.md` (global), then the account's `templates/work_init.md`; a resumed session gets the account's `templates/work_resume.md`. The meridian account's two templates hold a merge-train workflow (`merge/<branch>-to-dev|uat`) that triton no longer follows.

Today changing that means editing markdown by hand in `~/.cw/accounts/<account>/templates/`, and there is no per-project layer: whatever the account says reaches every project of the account. The workflow will keep changing, and the user wants to manage it from Orky without touching files, ideally by pointing at a Notion page that describes the current workflow.

## Goals

- In Orky, set **start instructions** for an account and, overriding it, for a project: free text plus a list of links (Notion pages first).
- A project's instructions, when set, **replace** its account's; an account's apply to every project without its own.
- Links are not read by the agent at every start. Orky reads each link once, keeps a **snapshot**, and pastes the snapshot into the prompt. The user presses **Refresh** to read it again and sees what changed before it is kept.
- Sessions get the same instructions whether started from Orky or from `cw work` in a terminal: CW reads them, Orky only edits them.
- Applies to a new task session and to a resumed one (see Resume).
- Orky shows everything an account sends at start: the account's existing `work_init.md`/`work_resume.md` are brought into Orky (see Import).

## Non-goals

- CW's fixed steps stay as they are: worktree, `TASK_NOTES.md`, `SHARED_CONTEXT.md`, rules, `/simplify`, skills. This feature adds a layer, it removes nothing from CW.
- No automatic refresh (no schedule, no refresh on start). Refresh is manual.
- No per-task override.
- Review, loop and general sessions are out of scope (builder's call to extend later; the prompt layer in CW should be reusable).

## Anti-goals

- A session silently starting without the workflow because a link could not be read. A failed refresh keeps the previous snapshot and says so; a link never read has no snapshot and the scope shows it as unread.
- A secret ending up in a prompt or a file through this feature: snapshots hold page text only.
- Two sources of truth: Orky must not keep instructions CW does not see.

## Approaches considered

1. **Orky edits layers CW reads; CW gains a project layer (chosen).** Orky writes the composed instructions to files CW reads at start; works from the terminal too. Needs a small CW change.
2. Orky keeps its own config and appends it to the prompt in `/api/cw/start`. No CW change, but `cw work` from a terminal misses it, and it is a second source of truth.
3. Agent reads the links via MCP at every start. Fresh, but not guaranteed (agent may skip it, connector may be down or unauthorized), slower, and you never know which version it read. Token cost is about the same as pasting, so it buys nothing.

Chosen: 1, with links kept as snapshots refreshed by hand (the user picked manual refresh).

## Design

### CW

- New layer read for `cw work` new sessions and resumes: the **project's** start instructions file if present, else the **account's**. Its content is appended to the prompt after the existing global/account `work_init.md` (new) or after the resume message and account `work_resume.md` (resume).
- `${task}`, `${project}`, `${branch}` are substituted as in the existing templates.
- **Which account (call made by Claude):** the account the session actually runs on (`--account`, the session's recorded account, then the project's). A project's own instructions win whatever the account.
- **Resume (call made by Claude):** a resumed conversation already holds the instructions, so CW does not paste them again. It pastes the current ones only when they changed since the session started (CW records a hash of what it sent in the session's metadata) or when the conversation could not be resumed and starts fresh.
- The account's existing `work_init.md`/`work_resume.md` keep working for an account Orky has not imported, so nothing breaks for users without Orky. The global `~/.cw/templates/work_init.md` is untouched.
- File locations are the builder's call; they must sit under `~/.cw` beside what they belong to (the account dir for an account; a per-project spot such as `~/.cw/sessions/<project>/`, which already holds `SHARED_CONTEXT.md`). Re-run `install.sh` after changing CW.

### Import (decided by the user)

The first time an account's block is opened and the account has `templates/work_init.md` or `templates/work_resume.md`, Orky brings their text into the block's text area, with a line saying it came from those files. On save, the files are moved to a backup beside them (not read by CW any more) and only Orky's instructions reach sessions. Nothing is moved until the user saves. For meridian this is where the user edits or drops the merge-train text.

### Orky core

- Source config in `<dataDir>/start-instructions.json`: per scope (`account:<name>` or `project:<name>`) `{ text, links: [{ url, title, snapshot, readAt, error? }] }`.
- On every save and refresh Orky composes the file CW reads: the text, then each link's snapshot under a heading naming its title, URL and read date. A scope with nothing left deletes its file (the project then falls back to the account).
- Refresh of a link: a headless run (`agent-runner.ts`, `keepToolResults` so the page comes back verbatim, not summarized) under the scope's account (a project's: the project's account), using that account's claude.ai connectors (Notion). It returns the new text **without saving**; the console shows the diff, and the user keeps it or not. **Notion pages only in v1 (call made by Claude):** the runner allows MCP tools only, and opening it to arbitrary web pages is a separate security decision. A link that is not a Notion page, or an account without a working Notion connector, fails with that reason.
- Routes under `/api/cw/start-instructions` behind the existing guard and token: read a scope (text, links with snapshot age, the effective source for a project: own or account's), save text and links, refresh one link (returns the candidate), keep a candidate. Local mode only, like the other file-writing routes.

### Console

- An **Start instructions** block on each account (Accounts page) and each project (project banner or a project settings drawer, builder's call).
- Text area, link list with title, "read 3 days ago", view snapshot, **Refresh** (shows the diff, Keep / Discard), remove.
- A project block says whether it uses its own instructions or inherits the account's, with a button to start its own from the account's.
- Show the size of what each session will receive (roughly in tokens), since it is pasted into every start.

## Left to the builder

- Exact file names and locations in `~/.cw`; how the composed text is laid out.
- How the diff is shown.
- Snapshot size limit and what happens past it (warn, not truncate silently).
- Tests: CW layer precedence (project over account, absent files), compose, refresh keeping the old snapshot on failure, routes behind the guard.

## Open

Nothing. Clearing meridian's merge-train text happens at import, by the user.
