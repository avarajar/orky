// Claude Code's Remote Control, read off a session's headless screen. `/remote-control` typed into the session
// first shows a choice (Enable Remote Control / Never mind, the first one selected), then either the session's
// link ("/remote-control is active · Continue here, on your phone, or at https://claude.ai/code/session_…") or why
// it cannot start (signed out of claude.ai). Fixtures: remote-control.ansi (Claude Code 2.1.346, signed in) and
// remote-control-signed-out.ansi.

const URL_PATTERN = /https:\/\/claude\.ai\/code\/[A-Za-z0-9_\-./?=&%]+/g
const ECHO = /^\s*[❯>]\s*\/remote-control\s*$/
const ANSWER = /^\s*⎿\s+(.*)$/

// the last Remote Control link on screen, null when there is none
export function findRemoteControlUrl(screen: string): string | null {
  const found = screen.match(URL_PATTERN)
  if (!found) return null
  return found[found.length - 1].replace(/[.,;:)]+$/, '')
}

// the Enable Remote Control choice is open with its first option selected, so Enter enables it
const CONFIRM = /^\s*❯\s*1\.\s*Enable Remote Control\b/m
export const remoteControlConfirmation = (screen: string): boolean => CONFIRM.test(screen)

// how many times `/remote-control` was submitted in what the screen still holds
export function remoteControlEchoes(screen: string): number {
  return screen.split('\n').filter(line => ECHO.test(line)).length
}

// what Claude Code answered to the last `/remote-control` when the answer holds no link, e.g. that it needs
// a claude.ai sign-in; null before it answers
export function remoteControlProblem(screen: string): string | null {
  const lines = screen.split('\n')
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (ECHO.test(lines[i])) { at = i; break }
  }
  if (at < 0) return null
  for (let i = at + 1; i < lines.length; i++) {
    const answer = ANSWER.exec(lines[i])
    if (!answer) continue
    const parts = [answer[1].trim()]
    // a long answer goes on over indented rows
    for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]) && !ANSWER.test(lines[j]); j++) parts.push(lines[j].trim())
    const text = parts.join(' ')
    return findRemoteControlUrl(text) ? null : text
  }
  return null
}
