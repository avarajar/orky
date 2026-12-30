import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { sessionKey } from '../config/types.js'
import { STATE_WORD } from '../config/words.js'
import { useNow } from '../hooks/useNow.js'
import { Icon } from '../shell/Icon.js'
import { Glyph } from '../shell/marks.js'
import { projectName } from './bits.js'
import { phoneFetch } from './phoneApi.js'
import { goBack } from './nav.js'
import { phoneTitle, shortWait, viewState } from './config.js'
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
  const state = viewState(entry)

  const resume = async () => {
    setResuming(true)
    try { if (await resumeSession(project, sessionDir)) await load() } finally { setResuming(false) }
  }

  return (
    <div class="ph-view">
      <header class="ph-bar">
        <button type="button" class="ph-round bare" aria-label="Back" onClick={goBack}><Icon name="back" /></button>
        <div class="ph-ti">
          <h1>{session ? phoneTitle(session) : sessionDir}</h1>
          <p><Glyph state={state} /><span>{STATE_WORD[state]}{entry ? ` ${shortWait(now - entry.since)}` : ''}</span><span>{projectName({ project })}</span></p>
        </div>
        <span class="ph-tag">Read only</span>
      </header>
      {screen.kind === 'text' ? (
        <pre ref={box} class="ph-screen" tabIndex={0} aria-label="Its terminal on the Mac" onScroll={e => {
          const el = e.currentTarget as HTMLPreElement
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}>{screen.text}</pre>
      ) : (
        <div class="ph-none">
          {screen.kind === 'loading' && <p>Reading the terminal</p>}
          {screen.kind === 'failed' && <p>{screen.error}</p>}
          {screen.kind === 'none' && <>
            <p>This session has no live terminal on the Mac.</p>
            <button type="button" class="ph-btn main" disabled={resuming} onClick={() => void resume()}>{resuming ? 'Resuming' : 'Resume'}</button>
          </>}
        </div>
      )}
    </div>
  )
}
