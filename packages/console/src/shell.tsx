import { signal } from '@preact/signals'

type Theme = 'dark' | 'light'
const THEME_KEY = 'forge-theme'

const readTheme = (): Theme => {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export const theme = signal<Theme>(readTheme())
document.documentElement.setAttribute('data-theme', theme.value)

export const setTheme = (next: Theme) => {
  theme.value = next
  // no colour fades one by one while everything changes at once
  document.documentElement.classList.add('o-switching')
  document.documentElement.setAttribute('data-theme', next)
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('o-switching')))
  try { localStorage.setItem(THEME_KEY, next) } catch {}
}

export const toggleTheme = () => setTheme(theme.value === 'dark' ? 'light' : 'dark')
