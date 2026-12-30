import type { IconName } from '../shell/Icon.js'

export type PaletteScope = 'all' | 'sessions' | 'projects' | 'pages'
export interface PaletteEntry {
  id: string
  scope: PaletteScope
  icon: IconName
  label: string
  hint: string
  // shown only once you type or pick its scope
  later?: boolean
  run: () => void
}

export const PALETTE_SHOWN = 40

// every word must appear somewhere in the label or its hint
export function findEntries(entries: PaletteEntry[], query: string, scope: PaletteScope): PaletteEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((e) => {
    if (scope !== 'all' && e.scope !== scope) return false
    if (e.later && !words.length && scope === 'all') return false
    const text = `${e.label} ${e.hint}`.toLowerCase()
    return words.every(w => text.includes(w))
  })
}
