import { showToast } from '@forge-dev/ui'
import { openAgentScreen } from '../shell/Ask.js'
import { sessionItems } from '../shell/menus.js'
import { markRead, type SessionView } from '../state/live.js'
import { dialog, type MenuItem } from '../state/nav.js'
import { remoteControl, restartAgent, startAgent, stopAgent } from './run.js'

type Items = Array<MenuItem | 'line'>

// stopping a turn that is running is asked again, where the menu was
function sure(s: SessionView, label: string, run: () => void): () => void {
  if (s.state !== 'working') return run
  return () => {
    const x = innerWidth - 24
    dialog.value = { type: 'actions', label: 'It is working. This stops its turn.', x, y: 112, items: [{ icon: 'x', label, run, danger: true }] }
  }
}

// the page's own choices before the ones every list has
export function pageItems(s: SessionView): Items {
  const items: Items = []
  if ((s.state === 'unread' || s.state === 'question') && !s.ask) items.push({ icon: 'check', label: 'Mark as read', run: () => markRead(s.id) })
  if (s.live && s.harness === 'claude') {
    items.push({ icon: 'term', label: 'Show Claude Code’s screen', run: () => openAgentScreen(s) })
    items.push({
      icon: 'phone', label: 'Go on in the Claude app',
      run: () => { void remoteControl(s).then((link) => { if (link) showToast(`Remote Control is on for ${link.account ?? s.account}`, 'success', { label: 'Open', run: () => { open(link.url, '_blank', 'noopener') } }) }) },
    })
  }
  if (s.kind !== 'login') {
    if (s.live) {
      items.push({ icon: 'again', label: 'Restart its agent', run: sure(s, 'Stop and restart', () => { void restartAgent(s) }) })
      items.push({ icon: 'x', label: 'Stop its agent', run: sure(s, 'Stop it', () => { void stopAgent(s) }) })
    } else items.push({ icon: 'again', label: s.archived ? 'Reopen it' : 'Open it again', run: () => { void startAgent(s) } })
  }
  return [...items, 'line', ...sessionItems(s).filter(i => i === 'line' || i.label !== 'Open')]
}
