import { type FunctionComponent } from 'preact'
import type { ProjectMaterial } from '@forge-dev/core'
import { imageUrl } from '../state/projectPages.js'

const Bars: FunctionComponent<{ widths: number[] }> = ({ widths }) => <span class="o-bars">{widths.map((w, i) => <i key={i} style={{ width: `${w}%` }} />)}</span>

// a piece of material drawn as the thing it is
export const Thing: FunctionComponent<{ project: string; m: ProjectMaterial }> = ({ project, m }) => {
  switch (m.kind) {
    case 'image': return <span class="o-ob o-photo"><img src={imageUrl(project, m.image)} alt="" loading="lazy" /></span>
    case 'note': return <span class="o-ob o-note">{m.note || m.title}</span>
    case 'file': return <span class="o-ob o-sheets"><span class="o-pg1"><b>{m.title.replace(/\.\w+$/, '').replace(/[-_]/g, ' ')}</b><Bars widths={[100, 92, 97, 60]} /></span></span>
    case 'link': return <span class="o-ob o-web"><span class="o-url">{m.from}</span><span class="o-bd"><b>{m.title}</b><Bars widths={[100, 86]} /></span></span>
    default: return <span class="o-ob o-page"><b>{m.title}</b><Bars widths={[100, 94, 98, 70, 100, 88]} /></span>
  }
}

export const fromWords = (m: ProjectMaterial): string => (m.kind === 'file' ? 'Only its name is kept' : m.from === 'You' ? (m.kind === 'note' ? 'You wrote it' : 'You added it') : m.from)
