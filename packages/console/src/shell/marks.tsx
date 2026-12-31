import { type ComponentChildren, type FunctionComponent, type JSX } from 'preact'
import { STATE_WORD, idBefore, type ViewState } from '../config/words.js'
import type { ProjectView, SessionKind } from '../state/live.js'
import { Icon, type IconName } from './Icon.js'

// Marks drawn from their props alone, shared with the phone, which must not load the console's state.

// a state is a shape first, then a colour
const SHAPE: Record<ViewState, JSX.Element> = {
  permission: <path d="M7 .8 13.2 7 7 13.2.8 7z" fill="currentColor" />,
  question: <path d="M7 1a5.6 5.2 0 0 1 0 10.4c-.6 0-1.2-.1-1.7-.2L2.3 13l.4-3A5.2 5.2 0 0 1 7 1Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" />,
  error: <path d="m2.5 2.5 9 9M11.5 2.5l-9 9" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" />,
  unread: <><circle cx="7" cy="7" r="6.4" fill="currentColor" /><path d="m4.2 7.3 2 2 3.7-4.2" fill="none" stroke="var(--knock)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></>,
  working: <circle class="o-live" cx="7" cy="7" r="5" fill="currentColor" />,
  idle: <circle cx="7" cy="7" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5" />,
  done: <path d="m3 7.5 2.7 2.7L11 4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />,
}
export const Glyph: FunctionComponent<{ state: ViewState; said?: boolean }> = ({ state, said }) => (
  <>
    {said && <span class="o-sr">{STATE_WORD[state]}. </span>}
    <svg class={`o-g o-st-${state}`} viewBox="0 0 14 14" aria-hidden="true">{SHAPE[state]}</svg>
  </>
)

const KIND: Record<SessionKind, { label: string; icon: IconName; look: string }> = {
  task: { label: 'Dev', icon: 'dev', look: 'task' }, review: { label: 'Review', icon: 'review', look: 'review' },
  loop: { label: 'Loop', icon: 'loop', look: 'loop' }, general: { label: 'General', icon: 'general', look: 'general' },
  create: { label: 'New project', icon: 'plus', look: 'task' }, login: { label: 'Sign in', icon: 'accounts', look: 'general' },
}
export const kindIcon = (kind: SessionKind): IconName => KIND[kind].icon
export const kindLabel = (kind: SessionKind): string => KIND[kind].label
export const KindIcon: FunctionComponent<{ kind: SessionKind }> = ({ kind }) => (
  <span class={`o-ty o-k-${KIND[kind].look}`} title={KIND[kind].label}><Icon name={KIND[kind].icon} /><span class="o-sr">{KIND[kind].label}. </span></span>
)
export const KindTag: FunctionComponent<{ kind: SessionKind }> = ({ kind }) => <span class={`o-tag o-k-${KIND[kind].look}`}>{KIND[kind].label}</span>

// a session's title after its ticket id, so a cut title keeps the id
export const SessionName: FunctionComponent<{ s: { ticket: string; title: string } }> = ({ s }) => {
  const id = idBefore(s)
  return <>{id && <><span class="o-id">{id}</span>{' '}</>}{s.title}</>
}

// a tag in the tone a helper gives as a token, such as prStatus
const TONES: Record<string, string> = { '--green': 'green', '--red': 'red', '--orange': 'orange', '--blue': 'blue', '--purple': 'purple' }
export const Tag: FunctionComponent<{ token?: string; children: ComponentChildren }> = ({ token = '', children }) => <span class={`o-tag o-t--${TONES[token] ?? 'plain'}`}>{children}</span>

export const Tile: FunctionComponent<{ project: Pick<ProjectView, 'id' | 'hue'>; class?: string }> = ({ project, class: cls = '' }) => (
  <span class={`o-tile o-hue-${project.hue} ${cls}`} aria-hidden="true">{(project.id[0] ?? '+').toUpperCase()}</span>
)
