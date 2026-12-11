import { signal } from '@preact/signals'
import type { QuickType } from '../config/types.js'

// shared by the start card and the new-task drawer
export const startInput = signal('')
export const typeOverride = signal<QuickType | null>(null)
// the project and account last picked in the start card; empty means none chosen yet
export const startProject = signal('')
export const startAccount = signal('')
// the start card's harness and model pick for the next start; empty means the default
export const startHarness = signal('')
export const startModel = signal<{ harness: string; id: string } | null>(null)
// the profile picked on the start card, CUSTOM_AGENT for a harness and model picked by hand, empty for the default
export const CUSTOM_AGENT = '__custom'
export const startProfile = signal('')

export const setStartInput = (value: string) => {
  startInput.value = value
  typeOverride.value = null
}
