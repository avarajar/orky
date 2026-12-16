# Session updates: new comments on a session's ticket, page and pull requests

## Intent

While a session is open, Orky watches what it is linked to (its Linear issue, its Notion page and its branch's GitHub pull requests) and shows what people wrote there since: comments, replies, reviews. The person reads it next to the session and decides. Nothing reaches the agent until the person sends it.

Why: today the person has to go to Linear, Notion and GitHub to find out that someone commented on the task they are working on, and usually finds out late.

## Goals

- New comments on the linked Linear issue, Notion page and pull requests show in the session within a few minutes.
- An unread count on the task row, the Lane card and the session's tab.
- Per update: **Send to agent** pastes it into the session's terminal; **Seen** dismisses it.

## Non-goals

- Replying, resolving or reacting from Orky.
- Watching closed or idle sessions: only sessions with a live terminal.
- Slack, Gmail or other connectors.
- Phone push (a later step; the phone can reuse the same endpoint).

## Anti-goals

- The agent acts on a comment nobody approved. No update is ever typed into a terminal without a click, and the click pastes without pressing Enter.
- Burning model tokens to poll. No headless agent runs; reads go straight to the connectors.
- Credentials or comment text leaving the machine other than to the service it came from.

## Constraints

- Linear and Notion are read through the account's claude.ai connectors, called directly over MCP with the account's OAuth token: `POST https://mcp-proxy.anthropic.com/v1/mcp/<server id>` with `Authorization: Bearer`, `X-Mcp-Client-Session-Id: <uuid>` (required) and `Accept: application/json, text/event-stream`; answers come as SSE `data:` lines. Server ids come from `GET /v1/mcp_servers` (`claude-connectors.ts` already calls it; rows carry `id`, `display_name`, `url`). Undocumented, like that endpoint: a change shows as a per-source error, never a crash.
- Spike results (2026-12-16): Linear `list_comments {issueId}` returns `{ comments: [{ id, author, body, createdAt, updatedAt, parentId, resolvedAt, quotedText, attachments, onBehalfOf }], hasNextPage }` in about 2.5 s including `initialize`. Notion `notion-get-comments {page_id, include_resolved}` is reachable; the comment shape still has to be pinned with a page that has comments.
- GitHub through `gh`, like `task-review.ts`.
- Local mode only, like the other per-machine features.

## Approaches

- **A. Connectors over MCP without the model (picked).** Cheap and fast, so it can poll every few minutes; relies on an undocumented proxy.
- B. A headless agent (`runAgent`) reads Linear and Notion. Works today, but each read takes minutes and spends tokens, so every 15–30 min at best.
- C. Linear and Notion APIs with their own tokens. Stable, but Notion only sees pages shared with the integration, and each service is its own client.

The person picked A.

## Design

### What a session watches

- Linear: the issue in `source_url` (identifier from the URL, as `ticketId` does).
- Notion: the page in `source_url`.
- GitHub: every pull request in the review state's `prs` (open and merged).
- The account is the session's account; its connectors are looked up by `display_name` (`Linear`, `Notion`).

### Server

- `mcp-proxy.ts`: `callConnectorTool(configDir, serverName, tool, args)`: credentials as `usage-claude.ts` reads them, server id from the connectors list, `initialize` + `notifications/initialized` + `tools/call`, SSE parsing, 15 s timeout. Injected `fetch` for tests.
- `session-updates.ts`: `SessionUpdates` keeps, per session, the updates read so far and which were seen, in `<dataDir>/session-updates.json`. Readers per source normalise to `{ id, source: linear|notion|github, author, body, at, url, thread? }`.
- Polling: GitHub every 2 min, Linear and Notion every 3 min, only for sessions with a live PTY; at most 4 reads at once; the clock backs off to 15 min after a source errors three times in a row.
- The first read of a source is the baseline: what exists then is history (shown folded, not counted), only later items are unread.
- The person's own comments are never unread (Linear `whoami`-style lookup through the connector, `gh api user`, Notion `notion-get-self`, cached per account).
- Routes under `/api/cw`: `GET /updates/:project/:sessionDir` (`{ sources: [{ source, state, detail, checkedAt }], items }`), `GET /updates` (unread counts per session, for rows and Lane), `POST /updates/:project/:sessionDir/seen` (`{ ids }` or `{ all: true }`), `POST /updates/:project/:sessionDir/send` (`{ id }`, pastes into the live terminal, 409 without one).
- Send pastes a short block: who, where, when, link and the body, marked as a comment from that person, without Enter. Bracketed paste so a multi-line body does not submit.

### Console

- TaskDetail's right panel: an **Updates** block above Pull requests: unread items first (source glyph, author, age, the body clamped to 6 lines, link), each with **Send to agent** and **Seen**; per-source state line when a source cannot be read (no connector, needs sign-in, error); older items folded under History.
- Unread count pill on TaskRow, the Lane card and the TopBar session tab.
- `hooks/useSessionUpdates.ts`: counts polled every 30 s, the open session's items every 30 s while its tab is active.
- Optional browser notification through the existing notification switch.

## The builder's calls

- Linear issue status changes are left out of v1 (comments only); easy to add as a second reader.
- No headless-agent fallback when the proxy fails: the source shows its error instead.
- Paste without Enter, so the person can add their own instruction before sending.
- Intervals, the history fold and the copy are the builder's.
