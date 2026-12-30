import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { introPlays } from '../config/intro.js'

const SWIM_MS = 1380
const LAND_MS = 520

// each part is its own layer, so it moves smoothly while the page behind is still loading
const Layer: FunctionComponent<{ cls?: string }> = ({ cls = '', children }) => <div class={`o-ilayer ${cls}`}><svg viewBox="0 0 64 64">{children}</svg></div>

// Orky surfaces inside its icon, then the icon takes its place in the sidebar
export const Intro: FunctionComponent = () => {
  const [on, setOn] = useState(introPlays)
  const box = useRef<HTMLDivElement>(null)
  const icon = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!on) return
    let left = false
    const land = (ms: number) => {
      if (left || !box.current || !icon.current) return
      left = true
      const from = icon.current.getBoundingClientRect()
      const to = document.querySelector('.o-mark svg')?.getBoundingClientRect()
      const seen = to && to.width > 0 && to.right > 0
      const move = seen
        ? `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(${to.width / from.width})`
        : 'scale(.9)'
      const timing: KeyframeAnimationOptions = { duration: ms, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }
      box.current.querySelector('.o-iback')?.animate({ opacity: 0 }, timing)
      box.current.querySelector('.o-itile')?.animate({ opacity: 1 }, timing)
      icon.current.animate(seen ? { transform: move } : { transform: move, opacity: 0 }, timing).finished.then(() => setOn(false), () => setOn(false))
    }
    const timer = setTimeout(() => land(LAND_MS), SWIM_MS)
    // any key or click goes straight to work, and answers nothing still hidden behind
    const skip = (e: Event) => {
      if (!left && e instanceof KeyboardEvent && !['Alt', 'Shift', 'Meta', 'Control'].includes(e.key) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      land(180)
    }
    const listening = new AbortController()
    for (const type of ['keydown', 'pointerdown']) window.addEventListener(type, skip, { capture: true, signal: listening.signal })
    return () => { clearTimeout(timer); listening.abort() }
  }, [])

  if (!on) return null
  return (
    <div class="o-intro" aria-hidden="true" ref={box}>
      <div class="o-iback" />
      <div class="o-iicon" ref={icon}>
        <i class="o-itile" />
        <Layer cls="o-iwave"><path d="M-32 41 q8 -3 16 0 t16 0 t16 0 t16 0 t16 0 t16 0 t16 0 V96 H-32 Z" fill="#5A68D8" fill-opacity=".42" /></Layer>
        <div class="o-iswim">
          <div class="o-irise">
            <Layer>
              <defs><linearGradient id="orky-if" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C3B1FF" /><stop offset="1" stop-color="#86A4FF" /></linearGradient></defs>
              <circle cx="32" cy="38" r="15" fill="none" stroke="url(#orky-if)" stroke-width="7" />
              <path d="M23 27 C28 22 31 16 40 7 C36 14 36 21 41 26 C36 23.5 29 23.5 23 27 Z" fill="url(#orky-if)" />
            </Layer>
            <Layer cls="o-ieye"><path d="M29 33 C33 29.5 40 30.5 40.5 35.5 C41 40 36 40.5 32.5 38.5 C30 37 28.5 35.5 29 33 Z" fill="#EEF0FF" /></Layer>
          </div>
        </div>
        {[[17, 42, 1.6], [47, 42, 1.9], [53, 43, 1.1]].map(([x, y, r]) => <Layer key={x} cls="o-idrop"><circle cx={x} cy={y} r={r} fill="#A9B4FF" /></Layer>)}
        <Layer cls="o-iwave o-inear"><path d="M-32 44 q8 3 16 0 t16 0 t16 0 t16 0 t16 0 t16 0 t16 0 V96 H-32 Z" fill="#2A3390" fill-opacity=".62" /></Layer>
      </div>
    </div>
  )
}
