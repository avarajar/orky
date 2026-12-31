import { fullTitle } from '../config/words.js'
import { type FunctionComponent } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { groupOf, waits, type SessionView } from '../state/live.js'
import { back, dialog, dropTab, focusKey, go, goBack, jump, jumpNext, openId, othersWait, strays, tabs, toSession } from '../state/nav.js'
import { Icon } from './Icon.js'
import { Glyph, Kbd, KindIcon, SessionName, Tile, kindLabel, stateWords, tileOf } from './pieces.js'

// The bar over the page, at the foot on a small window: the sessions you have open, in the order you opened them, then the ones that wait.

const Tab: FunctionComponent<{ s: SessionView; at: number; on: boolean }> = ({ s, at, on }) => (
  <div class={`o-tb ${on ? 'o-on' : ''} ${waits(s) ? 'o-needy' : ''}`}>
    <button type="button" class="o-tg" title={`${fullTitle(s)}\n${kindLabel(s.kind)} in ${s.project}, ${stateWords(s)}`} aria-current={on ? 'page' : undefined} aria-label={`${fullTitle(s)}, ${s.project}, ${stateWords(s)}`}
      onClick={() => { if (on) focusKey('reply'); else go(toSession(s.id)) }} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); dropTab(s.id) } }}>
      <Tile project={tileOf(s.project)} /><KindIcon kind={s.kind} /><span class="o-nm"><SessionName s={s} /></span>
      {groupOf(s) !== 'quiet' && <Glyph state={s.state} />}
      {s.fresh > 0 && <i class="o-dotn" aria-hidden="true" />}
      {at < 9 && <Kbd>⌃{at + 1}</Kbd>}
    </button>
    <button type="button" class="o-tx" title="Take it off the bar. It goes on" aria-label={`Take ${fullTitle(s)} off the bar`} onClick={() => dropTab(s.id)}><Icon name="x" /></button>
  </div>
)

export const Dock: FunctionComponent = () => {
  const strip = useRef<HTMLDivElement>(null)
  const here = openId.value
  const list = tabs.value
  const edges = () => {
    const e = strip.current
    if (!e) return
    e.classList.toggle('o-l', e.scrollLeft > 4)
    e.classList.toggle('o-r', e.scrollWidth - e.clientWidth - e.scrollLeft > 4)
  }
  useEffect(() => {
    strip.current?.querySelector('.o-tb.o-on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    edges()
  }, [here, list.length])
  useEffect(() => {
    const sized = new ResizeObserver(edges)
    if (strip.current) sized.observe(strip.current)
    return () => sized.disconnect()
  }, [])
  return (
    <div class="o-dockbar">
      <div class="o-dockl">
        {back.value && (
          <button type="button" class="o-dk o-word o-back" title={`Back to ${back.value.name}`} aria-label={`Back to ${back.value.name}`} onClick={goBack}>
            <Icon name="ret" /><span class="o-lab">Back</span><Kbd>esc</Kbd>
          </button>
        )}
      </div>
      <nav class="o-dock" aria-label="Open sessions">
        <div class="o-tabs" ref={strip} onScroll={edges}>{list.map((s, i) => <Tab key={s.id} s={s} at={i} on={s.id === here} />)}</div>
        <button type="button" class="o-dk o-opens" title="Open another session" aria-label="Open another session" onClick={() => { dialog.value = { type: 'palette', scope: 'sessions' } }}>
          <Icon name="plus" />{!list.length && <span class="o-nm">Open a session</span>}
        </button>
        {strays.value.length > 0 && <span class="o-sep" />}
        {strays.value.slice(0, 3).map(s => (
          <button key={s.id} type="button" class="o-dk o-needy" title={`${fullTitle(s)}\n${s.project}, ${stateWords(s)}`} aria-label={`${fullTitle(s)}, ${s.project}, ${stateWords(s)}`} onClick={() => jump(s.id)}>
            <Tile project={tileOf(s.project)} /><Glyph state={s.state} />
          </button>
        ))}
        {othersWait.value && (
          <>
            <span class="o-sep" />
            <button type="button" class="o-dk o-word" title="Next one that waits. Esc to come back" aria-label="Go to the next one that waits" onClick={jumpNext}>
              <span class="o-lab">Next</span><Icon name="open" /><Kbd>space</Kbd>
            </button>
          </>
        )}
      </nav>
      <span />
    </div>
  )
}
