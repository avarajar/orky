// Shared styles, all from the console's theme.css tokens
import { h } from 'preact'

const button = { font: 'inherit', fontSize: '13px', fontWeight: 500, lineHeight: '18px', padding: '5px 10px', borderRadius: '99px', border: 0, cursor: 'pointer', whiteSpace: 'nowrap' } as const

export const S = {
  card: { background: 'var(--raise)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--sh-back)' },
  meta: { fontSize: '13px', color: 'var(--ink-3)' },
  mono: { fontFamily: 'var(--mono)', fontSize: '12px' },
  num: { fontWeight: 600, fontVariantNumeric: 'tabular-nums', letterSpacing: '-.012em' },
  h2: { margin: 0, fontSize: '15px', fontWeight: 600, lineHeight: '20px' },
  primary: { ...button, fontWeight: 600, padding: '8px 16px', background: 'var(--btn-b)', color: 'var(--btn-ink)' },
  danger: { ...button, fontWeight: 600, padding: '8px 16px', background: 'var(--red-fill)', color: '#fff' },
  btn: { ...button, background: 'var(--fill)', color: 'var(--ink)' },
  field: { font: 'inherit', fontSize: '14px', background: 'var(--well)', color: 'var(--ink)', border: 0, boxShadow: 'var(--well-in)', borderRadius: '10px', padding: '8px 12px' },
  link: { background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--accent)', fontSize: '13px', fontWeight: 500 },
} as const

export const COLUMN_COLOR = {
  waiting: 'var(--state-perm)',
  halfDone: 'var(--state-wait)',
  qa: 'var(--blue)',
  ready: 'var(--green)',
  parked: 'var(--ink-2)',
} as const

export function Icon({ d, size = 14 }: { d: string; size?: number }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': 'true' }, h('path', { d }))
}

export function Dots() {
  return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
    h('circle', { cx: 5, cy: 12, r: 1.8 }), h('circle', { cx: 12, cy: 12, r: 1.8 }), h('circle', { cx: 19, cy: 12, r: 1.8 }))
}
