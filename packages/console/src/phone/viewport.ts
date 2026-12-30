import { visibleArea } from './config.js'

// iOS lays the keyboard over the page: the layout takes the part still visible, so what floats stays above it
export function followKeyboard(): void {
  const view = window.visualViewport
  if (!view) return
  const root = document.documentElement
  const fit = () => {
    const area = visibleArea(window.innerHeight, view)
    root.classList.toggle('ph-kb', area !== null)
    if (area) {
      root.style.setProperty('--vh', `${area.height}px`)
      root.style.setProperty('--vt', `${area.top}px`)
      const field = document.activeElement
      if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) field.scrollIntoView({ block: 'nearest' })
    } else {
      root.style.removeProperty('--vh')
      root.style.removeProperty('--vt')
    }
  }
  view.addEventListener('resize', fit)
  view.addEventListener('scroll', fit)
}
