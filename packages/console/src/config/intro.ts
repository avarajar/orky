const KEY = 'orky.intro'

// once per window: a reload goes straight to the page
export function introPlays(): boolean {
  try {
    if (sessionStorage.getItem(KEY) || document.visibilityState !== 'visible' || matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    sessionStorage.setItem(KEY, '1')
    return true
  } catch {
    return false
  }
}
