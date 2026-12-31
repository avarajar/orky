import { type ComponentChildren, type FunctionComponent, type JSX } from 'preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { warmTone } from '../config/limits.js'
import { plural } from '../config/words.js'
import { STATE_WORD, projectOfId, type ProjectView, type SessionView } from '../state/live.js'
import { toggleSide } from '../state/nav.js'
import { Icon, type IconName } from './Icon.js'

// Small shared pieces of the shell; their looks are in styles/shell.css.

export { Glyph, kindIcon, KindIcon, kindLabel, KindTag, SessionName, Tag, Tile } from './marks.js'

export const tileOf = (project: string): Pick<ProjectView, 'id' | 'hue'> => projectOfId(project) ?? { id: project, hue: 1 }
export const ProjectName: FunctionComponent<{ project: string }> = ({ project }) => <span class={`o-pj o-hue-${tileOf(project).hue}`}>{project}</span>

export const Ring: FunctionComponent<{ percent: number }> = ({ percent }) => (
  <svg class="o-ring" viewBox="0 0 18 18" aria-hidden="true">
    <circle cx="9" cy="9" r="7" />
    <circle class="o-v" cx="9" cy="9" r="7" style={{ stroke: `var(${warmTone(percent)})` }} pathLength={100} stroke-dasharray={`${percent} 100`} />
  </svg>
)
export const Meter: FunctionComponent<{ percent: number }> = ({ percent }) => (
  <span class="o-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, percent)}%`, background: `var(${warmTone(percent)})` }} /></span>
)

export const Kbd: FunctionComponent = ({ children }) => <kbd class="o-k" aria-hidden="true">{children}</kbd>

export const Fresh: FunctionComponent<{ s: SessionView }> = ({ s }) => s.fresh > 0
  ? <span class="o-cnt"><span class="o-sr">{plural(s.fresh, 'new update')}</span><span aria-hidden="true">{s.fresh}</span></span>
  : null

export const stateWords = (s: SessionView): string => (s.fresh ? plural(s.fresh, 'new update') : STATE_WORD[s.state].toLowerCase())

// k is what focusKey looks for, and what a jump back returns to
type ButtonProps = Omit<JSX.IntrinsicElements['button'], 'k'> & { k?: string }
export const IconButton: FunctionComponent<ButtonProps & { icon: IconName; label: string; hint?: string; keys?: string }> = ({ icon, label, hint, keys, k, class: cls = '', ...rest }) => (
  <button type="button" class={`o-icon ${cls}`} data-k={k} title={hint ?? label} aria-label={label} {...rest}>
    <Icon name={icon} />{keys && <Kbd>{keys}</Kbd>}
  </button>
)

// a text field as tall as its text
export const Growing: FunctionComponent<Omit<JSX.IntrinsicElements['textarea'], 'onInput' | 'value'> & { k?: string; value: string; label: string; onText: (text: string) => void; onEnter?: () => void }> = ({ k, value, label, onText, onEnter, ...rest }) => {
  const ref = useRef<HTMLTextAreaElement>(null)
  const fit = () => {
    const t = ref.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${t.scrollHeight}px`
  }
  useLayoutEffect(fit, [value])
  useEffect(() => {
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [])
  const enter = onEnter && ((e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); onEnter() } })
  return <textarea class="o-text" ref={ref} data-k={k} rows={1} aria-label={label} placeholder={label} value={value} onInput={e => onText(e.currentTarget.value)} onKeyDown={enter} {...rest} />
}

/* ── A sheet: a bar that turns to glass once something passes under it, a scroller and what floats over its end ── */

const scrolls = new Map<string, { top: number; atEnd: boolean }>()

export interface SheetProps {
  // names the scroller, so each one comes back where you left it
  scroll: string
  title: ComponentChildren
  actions?: ComponentChildren
  float?: ComponentChildren
  // a conversation stays at its end while new lines arrive
  end?: boolean
  class?: string
  scrollClass?: string
  children?: ComponentChildren
}

export const Sheet: FunctionComponent<SheetProps> = ({ scroll, title, actions, float, end = false, class: cls = 'o-centre', scrollClass = '', children }) => {
  const sheet = useRef<HTMLElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const pinned = useRef(end)

  useLayoutEffect(() => {
    const e = box.current!
    const was = scrolls.get(scroll)
    pinned.current = end && (was?.atEnd ?? true)
    e.scrollTop = pinned.current ? e.scrollHeight : was?.top ?? 0
  }, [scroll])
  useLayoutEffect(() => { if (pinned.current) box.current!.scrollTop = box.current!.scrollHeight })
  // what floats never hides the end: the page is padded by its height
  useEffect(() => {
    const f = foot.current
    if (!f) return
    const sized = new ResizeObserver(() => {
      sheet.current?.style.setProperty('--fh', `${f.offsetHeight}px`)
      if (pinned.current && box.current) box.current.scrollTop = box.current.scrollHeight
    })
    sized.observe(f)
    return () => sized.disconnect()
  }, [Boolean(float)])

  const onScroll = () => {
    const e = box.current!
    const atEnd = e.scrollHeight - e.scrollTop - e.clientHeight < 40
    pinned.current = end && atEnd
    scrolls.set(scroll, { top: e.scrollTop, atEnd })
    sheet.current?.classList.toggle('o-scrolled', e.scrollTop > 10)
  }

  return (
    <section class={`o-sheet ${cls}`} ref={sheet}>
      <header class="o-bar">
        <IconButton class="o-only-s" icon="menu" k="openside" label="Show projects" onClick={toggleSide} />
        <div class="o-bt">{typeof title === 'string' ? <span class="o-small" aria-hidden="true">{title}</span> : title}</div>
        <div class="o-br">{actions}</div>
      </header>
      <div class={`o-scroll ${scrollClass}`} data-scroll={scroll} ref={box} onScroll={onScroll}>{children}</div>
      {float && <div class="o-float" ref={foot}>{float}</div>}
    </section>
  )
}
