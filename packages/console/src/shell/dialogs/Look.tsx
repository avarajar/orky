import { type FunctionComponent } from 'preact'
import { fromWords, Thing } from '../../components/Thing.js'
import { LIMIT } from '../../config/projectPage.js'
import { dialog, type Dialog } from '../../state/nav.js'
import { imageUrl, pages, renameMaterial } from '../../state/projectPages.js'
import { Dlg } from '../Dlg.js'
import { IconButton } from '../pieces.js'

const close = () => { dialog.value = null }

// one piece of a project's material, large
export const Look: FunctionComponent<{ d: Extract<Dialog, { type: 'look' }> }> = ({ d }) => {
  const m = pages.value[d.project]?.page.material.find(x => x.id === d.material)
  if (!m) return null
  return (
    <Dlg title={m.title || 'Material'} class={`o-look ${m.kind === 'image' ? 'o-pict' : m.kind === 'note' ? 'o-paper' : ''}`} onClose={close}>
      <div class="o-lk-in">
        {m.kind === 'image' ? <img src={imageUrl(d.project, m.image)} alt={m.title} /> : m.kind === 'note' ? <div class="o-lk-note" tabIndex={0}>{m.note || m.title}</div> : <Thing project={d.project} m={m} />}
      </div>
      <div class="o-lk-bar">
        <div>
          <input class="o-lk-name" aria-label="Its name" placeholder="Name it" maxLength={LIMIT.title} value={m.title} onInput={e => renameMaterial(d.project, m.id, e.currentTarget.value)} />
          <span>{fromWords(m)}</span>
        </div>
        {'url' in m && <a class="o-btn" href={m.url} target="_blank" rel="noreferrer">Open</a>}
        <IconButton icon="x" label="Close" data-first onClick={close} />
      </div>
    </Dlg>
  )
}
