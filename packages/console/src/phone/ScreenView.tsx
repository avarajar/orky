import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { getHarnessStyle, getTypeStyle, projectOf, sessionKey, sessionLabel, stateLabel } from '../config/types.js'
import { useNow } from '../hooks/useNow.js'
import { phoneFetch } from './phoneApi.js'
import { goBack } from './nav.js'
import { shortWait } from './config.js'
import { phoneSpaces, phoneStates, resumeSession, watchPhoneData } from './store.js'

const REFRESH_MS = 2000

type Screen = { kind: 'loading' } | { kind: 'text'; text: string } | { kind: 'none' } | { kind: 'failed'; error: string }

// The session's place on the phone. For now its terminal's screen, read only: the phone never gets a writable terminal.
export const ScreenView: FunctionComponent<{ project: string; sessionDir: string }> = ({ project, sessionDir }) => {
  useEffect(() => watchPhoneData(), [])
  const now = useNow()
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' })
  const [resuming, setResuming] = useState(false)
  const box = useRef<HTMLPreElement>(null)
  // follow the bottom as the agent writes, unless the user scrolled up to read
  const pinned = useRef(true)

  const load = async () => {
    const res = await phoneFetch<{ screen: string }>(`/api/cw/screen/${encodeURIComponent(project)}/${encodeURIComponent(sessionDir)}`)
    if (res.ok) setScreen({ kind: 'text', text: res.data.screen })
    else if (res.kind === 'refused' && res.status === 404) setScreen({ kind: 'none' })
    else if (res.kind === 'refused') setScreen({ kind: 'failed', error: res.error ?? 'The screen could not be read' })
    // unreachable and unpaired show the banner and the pairing screen; the last screen stays meanwhile
  }

  useEffect(() => {
    setScreen({ kind: 'loading' })
    pinned.current = true
    void load()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [project, sessionDir])

  useEffect(() => {
    const el = box.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [screen])

  const session = (phoneSpaces.value ?? []).find(s => s.project === project && s.sessionDir === sessionDir)
  const entry = session ? phoneStates.value[sessionKey(session)] : phoneStates.value[`${project}::${sessionDir}`]
  const facts = [
    session ? getTypeStyle(session.type).label : null,
    session ? projectOf(session) : project,
    session?.harness ? getHarnessStyle(session.harness).label : null,
    entry ? `${stateLabel(entry)} ${shortWait(now - entry.since)}` : null,
  ].filter(Boolean).join(' · ')

  const resume = async () => {
    setResuming(true)
    try { if (await resumeSession(project, sessionDir)) await load() } finally { setResuming(false) }
  }

  return (
    <div class="ph-view">
      <header class="ph-chathdr">
        <button class="ph-back" aria-label="Back" onClick={goBack}>‹</button>
        <div class="ph-ti">
          <b>{session ? sessionLabel(session) : sessionDir}</b>
          <span>{facts}</span>
        </div>
        <span class="ph-tag">Read only</span>
      </header>
      {screen.kind === 'text' ? (
        <pre ref={box} class="ph-screen" onScroll={e => {
          const el = e.currentTarget as HTMLPreElement
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}>{screen.text}</pre>
      ) : (
        <div class="ph-screen-note">
          {screen.kind === 'loading' && <p>Reading the terminal…</p>}
          {screen.kind === 'failed' && <p>{screen.error}</p>}
          {screen.kind === 'none' && <>
            <p>This session has no live terminal on the Mac.</p>
            <button class="ph-btn primary" style={{ flex: 'none', padding: '0 22px' }} disabled={resuming} onClick={resume}>{resuming ? 'Resuming…' : 'Resume'}</button>
          </>}
        </div>
      )}
    </div>
  )
}
