// The banner on Home: the board's three counts that ask for something, and a way in
import { h } from 'preact'
import { definePanel, type PanelProps } from '@forge-dev/sdk'
import { useRady } from './load'
import { summarize, type Column } from './rules'
import { COLUMN_COLOR, S } from './ui'

function Cell({ n, label, color }: { n: number; label: string; color: string }) {
  return h('span', { style: { display: 'flex', alignItems: 'baseline', gap: '6px', padding: '0 4px' } },
    h('span', { style: { ...S.num, fontSize: '17px', color: n ? color : 'var(--ink-4)' } }, n),
    h('span', { style: { fontSize: '13px', color: 'var(--ink-2)' } }, label))
}

function Banner({ forge }: PanelProps) {
  const { data } = useRady()
  if (!data) return null
  const items = summarize(data, 14, Date.now()).flatMap(p => p.items)
  const count = (col: Column) => items.filter(i => i.col === col).length
  return h('div', { style: { ...S.card, padding: '12px 18px', display: 'flex', alignItems: 'center', gap: '8px 14px', flexWrap: 'wrap' } },
    h('b', { style: { fontSize: '15px', fontWeight: 600 } }, 'Rady'),
    h('span', { style: S.meta }, 'all projects · 14 days'),
    h(Cell, { n: count('waiting'), label: 'waiting on you', color: COLUMN_COLOR.waiting }),
    h(Cell, { n: count('halfDone'), label: 'half done', color: COLUMN_COLOR.halfDone }),
    h(Cell, { n: count('ready'), label: 'ready to close', color: COLUMN_COLOR.ready }),
    h('button', { type: 'button', style: { ...S.primary, marginLeft: 'auto' }, onClick: () => forge.openPage() }, 'Open board'))
}

export default definePanel({ id: 'banner', title: 'Rady', component: Banner })
