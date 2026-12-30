import type { ComponentChildren, FunctionComponent } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { showToast } from '@forge-dev/ui'
import { projectOf, projectToken } from '../config/types.js'
import { appendText } from '../config/voice.js'
import { useDictation } from '../hooks/useDictation.js'
import { Icon, type IconName } from '../shell/Icon.js'
import { Tile } from '../shell/marks.js'
import { sendReply } from './store.js'

// Pieces every place of the phone shares; their looks are in phone.css.

export const NO_PROJECT = 'No project'
export const projectName = (s: { project: string }): string => projectOf(s) || NO_PROJECT
export const ProjectTile: FunctionComponent<{ project: string }> = ({ project }) => (
  <Tile project={{ id: project, hue: project === NO_PROJECT ? 0 : Number(projectToken(project).slice(-1)) }} />
)

/* ── A place: a bar that turns to glass once something passes under it, and what floats over its end ── */

export const Place: FunctionComponent<{ bar: ComponentChildren; float?: ComponentChildren; end?: unknown; children?: ComponentChildren }> = ({ bar, float, end, children }) => {
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(end !== undefined)
  const [under, setUnder] = useState(false)
  const toEnd = () => { const e = box.current; if (e && pinned.current) e.scrollTop = e.scrollHeight }
  useLayoutEffect(toEnd, [end])
  // the keyboard and a growing reply take room from the page, which stays at its end
  useEffect(() => {
    if (end === undefined) return
    const sized = new ResizeObserver(toEnd)
    sized.observe(box.current!)
    sized.observe(box.current!.firstElementChild!)
    return () => sized.disconnect()
  }, [end === undefined])
  return (
    <div class="ph-scroll" ref={box} onScroll={e => {
      const el = e.currentTarget
      pinned.current = end !== undefined && el.scrollHeight - el.scrollTop - el.clientHeight < 40
      setUnder(el.scrollTop > 6)
    }}>
      <div class="ph-in">
        <header class={under ? 'ph-bar under' : 'ph-bar'}>{bar}</header>
        {children}
        {float && <div class="ph-float">{float}</div>}
      </div>
    </div>
  )
}

/* ── A sheet ── */

const LEAVES_MS = 240
const DRAG_CLOSES = 90
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary'

export const PhoneSheet: FunctionComponent<{ open: boolean; title: string; onClose: () => void; children?: ComponentChildren }> = ({ open, title, onClose, children }) => {
  const [shown, setShown] = useState(open)
  const panel = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLElement | null>(null)
  const from = useRef<number | null>(null)

  useEffect(() => {
    if (!open) {
      const timer = setTimeout(() => setShown(false), LEAVES_MS)
      return () => clearTimeout(timer)
    }
    setShown(true)
  }, [open])

  const here = open && shown
  useEffect(() => {
    if (!here) return
    back.current = document.activeElement as HTMLElement | null
    panel.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return }
      if (e.key !== 'Tab' || !panel.current) return
      const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const edge = e.shiftKey ? all[0] : all[all.length - 1]
      if (document.activeElement === edge || !panel.current.contains(document.activeElement)) {
        e.preventDefault()
        all[e.shiftKey ? all.length - 1 : 0]?.focus()
      }
    }
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', onKey)
      if (back.current?.isConnected) back.current.focus({ preventScroll: true })
    }
  }, [here])

  if (!open && !shown) return null
  // its content goes at once, so a countdown or a recording ends with the tap; the panel keeps its height on the way out
  const height = open ? undefined : panel.current?.offsetHeight
  const drag = (y: number) => { if (from.current !== null && panel.current) panel.current.style.translate = `0 ${Math.max(0, y - from.current)}px` }
  const drop = (y: number) => {
    if (from.current === null) return
    const far = y - from.current
    from.current = null
    if (far > DRAG_CLOSES) onClose()
    else if (panel.current) panel.current.style.translate = ''
  }
  return (
    <div class={open ? 'ph-over' : 'ph-over out'}>
      <div class="ph-scrim" onClick={onClose} />
      <div class="ph-sheet" ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={height ? { height: `${height}px` } : undefined}>
        <div class="ph-sheet-hd"
          onPointerDown={e => { if ((e.target as Element).closest('button')) return; from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={e => drag(e.clientY)} onPointerUp={e => drop(e.clientY)} onPointerCancel={() => drop(from.current ?? 0)}>
          <i class="ph-grab" />
          <h2>{title}</h2>
          <button type="button" class="ph-round" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </div>
        {open && <div class="ph-sheet-in">{children}</div>}
      </div>
    </div>
  )
}

/* ── Rows ── */

export const Row: FunctionComponent<{ icon: IconName; label: string; detail?: string; value?: ComponentChildren; disabled?: boolean; onClick: () => void }> = ({ icon, label, detail, value, disabled, onClick }) => (
  <button type="button" class="ph-row" disabled={disabled} onClick={onClick}>
    <span class="ph-row-i"><Icon name={icon} /></span>
    <span class="ph-row-t"><b>{label}</b>{detail && <small>{detail}</small>}</span>
    {value}
  </button>
)

/* ── Voice and replies ── */

type Dictation = ReturnType<typeof useDictation>

export const MicButton: FunctionComponent<{ dictation: Dictation; label: string; stopLabel?: string; disabled?: boolean; class?: string }> = ({ dictation, label, stopLabel = 'Stop', disabled, class: cls = '' }) => {
  const { phase, seconds } = dictation
  const on = phase === 'recording'
  return (
    <button type="button" class={`ph-mic ${on ? 'rec' : ''} ${cls}`} aria-label={on ? `${stopLabel}, ${seconds} seconds` : label}
      disabled={disabled || phase === 'opening' || phase === 'transcribing'}
      onClick={() => on ? dictation.stop() : void dictation.start()}>
      {on ? <i class="ph-stop" /> : <Icon name={phase === 'transcribing' ? 'spin' : 'mic'} class={phase === 'transcribing' ? 'o-spin' : ''} />}
    </button>
  )
}

// a message to the agent, typed or said; direct: what is said goes straight to it
export const ReplyBox: FunctionComponent<{ project: string; sessionDir: string; placeholder: string; blocked?: boolean; direct?: boolean; class?: string }> = ({ project, sessionDir, placeholder, blocked = false, direct = false, class: cls = '' }) => {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const dictation = useDictation((heard) => {
    if (direct) void sendReply(project, sessionDir, heard)
    else setText(t => appendText(t, heard))
  })
  useEffect(() => {
    if (!dictation.setupOpen) return
    dictation.closeSetup()
    showToast('Set up voice input in Orky on the Mac first', 'info')
  }, [dictation.setupOpen])
  useLayoutEffect(() => {
    const f = field.current!
    f.style.height = 'auto'
    f.style.height = `${f.scrollHeight}px`
  }, [text])
  const send = async () => {
    const value = text.trim()
    if (!value) return
    setBusy(true)
    try { if (await sendReply(project, sessionDir, value)) setText('') } finally { setBusy(false) }
  }
  return (
    <div class={`ph-comp ${cls}`}>
      <textarea ref={field} rows={1} aria-label={placeholder} placeholder={placeholder} disabled={blocked} value={text} onInput={e => setText(e.currentTarget.value)} />
      <MicButton dictation={dictation} disabled={blocked} label={direct ? 'Reply by voice' : 'Dictate'} stopLabel={direct ? 'Stop and send' : 'Stop'} />
      <button type="button" class={text.trim() ? 'ph-send ready' : 'ph-send'} aria-label="Send" disabled={blocked || busy || !text.trim()} onClick={() => void send()}><Icon name="up" /></button>
    </div>
  )
}
