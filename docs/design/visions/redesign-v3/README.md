# Redesign v3: layout proposals

Open `project-home-2/index.html`. The need and the rules are in `BRIEF.md`; the data in `shared/data.js` is invented.

Four proposals were compared: conversations, projects, one page and side by side. `project-home-2/` is the refined version of the chosen one; the others were not kept.

Status: implemented, see `docs/superpowers/specs/2026-12-30-orky-redesign-design.md`. `project-home-2/INVENTORY.md` says where each part of today's Orky lives in it; `agent-rooms.js` there is built from the console's `AgentRooms.tsx`. No product code depends on these files.

## Sources

- Claude Projects with coordinator (claude.ai/code, desktop Code tab, public beta): <https://code.claude.com/docs/en/claude-projects>, <https://support.claude.com/en/articles/18672918-turn-on-the-new-version-of-projects-for-your-team-or-enterprise-organization>
- Claude Cowork projects (local folder): <https://claude.com/docs/cowork/guide/projects>, <https://support.claude.com/en/articles/14116274-organize-your-tasks-with-projects-in-claude-cowork>
- Linear projects, documents and coding: <https://linear.app/docs/projects>, <https://linear.app/docs/project-documents>
- Replit Design canvas: <https://docs.replit.com/references/design/canvas>, <https://docs.replit.com/design/design-vs-build>
- Claude Design (inside Claude): <https://support.claude.com/en/articles/14604416-get-started-with-claude-design>
- v0: <https://v0.app/docs/github>, <https://v0.app/docs/git-import>
- Figma Make: <https://help.figma.com/hc/en-us/articles/35463818346647-Push-from-Figma-Make-to-GitHub>, <https://help.figma.com/hc/en-us/articles/44220165255063-Use-Git-with-Figma-Make-and-code-layers>
- Lovable: <https://docs.lovable.dev/features/plan-mode>, <https://docs.lovable.dev/integrations/github>
- Kiro specs: <https://kiro.dev/docs/specs>, <https://kiro.dev/docs/specs/quick-spec>
- ChatGPT / Codex desktop projects: <https://learn.chatgpt.com/docs/projects>, <https://community.openai.com/t/convert-chat-based-work-projects-into-local-folder-projects/1388508>
- Capture references: Notion, Are.na, Obsidian Canvas, tldraw: <https://www.notion.com/help/embed-and-connect-other-apps>, <https://www.notion.com/help/link-previews>
- Codex app (now inside the ChatGPT desktop app): <https://learn.chatgpt.com/docs/projects.md>, <https://learn.chatgpt.com/docs/notifications.md>
- Cursor Agents Window (renamed Grok Build on 2026-11-30): <https://cursor.com/docs/agent/agents-window.md>, <https://cursor.com/changelog/3-1>
- Conductor (Meta): <https://www.conductor.build/changelog.md>, <https://www.conductor.build/changelog/0.107.0-introducing-conductors>
- Linear Workbench (beta): <https://linear.app/docs/workbench>, <https://linear.app/workbench>
- Paradev (formerly Superset): <https://superset.sh/>, <https://superset.sh/changelog>
- GitHub Copilot app: <https://docs.github.com/en/copilot/how-tos/github-copilot-app/working-with-projects>, <https://docs.github.com/en/copilot/how-tos/github-copilot-app/agent-sessions>
- Zed (agentic layout): <https://zed.dev/docs/ai/parallel-agents.md>, <https://zed.dev/docs/ai/terminal-threads.md>
- Warp: <https://docs.warp.dev/terminal/windows/vertical-tabs.md>, <https://docs.warp.dev/agents/capabilities/agent-notifications.md>
- Claude Code desktop, Code tab: <https://code.claude.com/docs/en/desktop.md>, <https://www.claude.com/docs/cowork/changelog>
- Claude Projects, new version (beta; Code tab and claude.ai): <https://code.claude.com/docs/en/claude-projects.md>, <https://support.claude.com/en/articles/9517075-what-are-projects>
- Claude Cowork and classic projects (now merged with chat): <https://claude.com/docs/cowork/guide/projects.md>, <https://support.claude.com/en/articles/14116274-organize-your-tasks-with-projects-in-claude-cowork>
- Agent view in the CLI (claude agents, research preview): <https://code.claude.com/docs/en/agent-view.md>
- Claude Code in VS Code: <https://code.claude.com/docs/en/vs-code-guide.md>
- Claude Code on the web and Artifacts: <https://code.claude.com/docs/en/claude-code-on-the-web.md>, <https://code.claude.com/docs/en/artifacts.md>
- HEY: Focus & Reply, and the piles: <https://www.hey.com/features/reply-mode/>, <https://www.hey.com/features/reply-later/>
- Castro: inbox, queue, archive and the player bar: <https://www.macstories.net/reviews/castro-2-review/>, <https://sixcolors.com/post/2016/08/castro-2-inbox-triage-for-podcast-episodes/>
- Things 3: Today as a page, the title as navigation: <https://culturedcode.com/things/features/>, <https://en.wikipedia.org/wiki/Things_(software)>
- Zen Browser: Glance and paired tabs: <https://docs.zen-browser.app/user-manual/glance>, <https://docs.zen-browser.app/user-manual/split-view>
- Superhuman: Get Me To Zero, and reminders: <https://help.superhuman.com/article/503-get-me-to-zero>, <https://help.superhuman.com/hc/en-us/articles/46005833597709-Achieve-Inbox-Zero>
- Missive: two kinds of message in one thread: <https://missiveapp.com/docs/get-started/missive-interface>
- DaVinci Resolve, Cut page: source tape and dual timeline: <https://www.blackmagicdesign.com/products/davinciresolve/cut>
- Capture One culling (with Lightroom's flag rules): <https://photofocus.com/software/cull-images-faster-than-ever-in-capture-one-23/>, <https://support.captureone.com/hc/en-us/articles/7185822431645 (search extract only, page refused the download)>
- Milanote: Unsorted tray and the brief as columns: <https://help.milanote.com/en/articles/111399-unsorted-notes>, <https://milanote.com/guide/creative-brief>
- Final Cut Pro: used and unused material: <https://support.apple.com/guide/final-cut-pro/ver3bf664ce4/mac>, <https://support.apple.com/guide/final-cut-pro/ver65764b45/mac>
- Ableton Live: Session View: <https://www.ableton.com/en/live-manual/12/session-view/>
- niri, scrolling window manager: <https://github.com/niri-wm/niri/blob/main/docs/wiki/Development:-Design-Principles.md>, <https://github.com/niri-wm/niri/blob/main/docs/wiki/Overview.md>
- StarCraft II: alert key, idle-worker button, control groups, saved camera spots: <https://news.blizzard.com/en-us/article/6640645/game-guide-simplified-controls>, <https://news.blizzard.com/en-us/article/4552955/game-guide-special-control>
- Electronic flight strips (TATIC at São Paulo tower; US patent 9092748): <https://commons.wikimedia.org/wiki/File:TATIC_Electronic_Flight_Strip_system_at_Sao_Paulo_Itnl.jpg>, <https://patents.google.com/patent/US9092748B2/en>
- Airbus ECAM warning display and control panel (FlyByWire A32NX docs): <https://docs.flybywiresim.com/pilots-corner/a32nx/a32nx-briefing/flight-deck/pedestal/ecam-control/>, <https://docs.flybywiresim.com/pilots-corner/a32nx/a32nx-briefing/flight-deck/front/upper-ecam/>
- Toast kitchen display: <https://doc.toasttab.com/doc/platformguide/platformKDSOverview.html>, <https://doc.toasttab.com/doc/platformguide/adminRedisplayingTickets.html>
- Viz Mosart rundown, with program and preview switching: <https://docs.vizrt.com/viz-mosart-users-guide/5.5/Rundown_View.html>, <https://docs.vizrt.com/viz-mosart-users-guide/5.5/Operating_from_the_Rundown_View.html>
- Flighty: <https://developer.apple.com/news/?id=970ncww4>, <https://techcrunch.com/2022/09/08/flightys-app-will-bring-flight-tracking-and-more-to-your-ios-16-lock-screen/amp/>
- macOS 27 Golden Gate: System Settings, App Store, Finder (current Apple baseline): <https://www.macrumors.com/2026/06/09/macos-golden-gate-liquid-glass/>, <https://www.macstories.net/stories/macos-27-the-macstories-review/3/>, <https://sixcolors.com/post/2026/09/macos-27-golden-gate-review-bridging-the-tahoe-gap/>
- Siri app, macOS 27 (Apple's own list of conversations): <https://www.apple.com/os/macos/>
- Xcode 27 with a coding agent: <https://developer.apple.com/xcode/>
- Freeform and Mail, macOS 27: <https://www.macwelt.de/article/3176543/macos-27-golden-gate-neue-apps.html>, <https://www.apple.com/os/macos/>
- Notes, Journal, Music (macOS 27 user guides): <https://support.apple.com/guide/notes/welcome/mac>, <https://support.apple.com/guide/journal/welcome/mac>, <https://support.apple.com/guide/music/welcome/mac>
- Things 3.26 (App Store Mac winner 2026): <https://culturedcode.com/things/>, <https://apps.apple.com/us/app/things-3/id904280696>
- Linear refresh, March 2026: <https://linear.app/now/behind-the-latest-design-refresh>
- Raycast Agents (December 2026): <https://www.raycast.com/changelog>
- Craft (current home page): <https://www.craft.do/>
