import { type ComponentChildren, type FunctionComponent } from 'preact'
import { useMemo } from 'preact/hooks'
import { parseInline, parseMarkdown, type Block, type Inline } from './markdown.js'

const line = (parts: Inline[]): ComponentChildren => parts.map((p, i) => {
  if (p.t === 'text') return p.text
  if (p.t === 'code') return <code key={i}>{p.text}</code>
  if (p.t === 'bold') return <b key={i}>{line(p.kids)}</b>
  return <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>
})
const words = (text: string) => line(parseInline(text))

const BlockView: FunctionComponent<{ b: Block }> = ({ b }) => {
  if (b.t === 'code') return <pre class="o-code" tabIndex={0}>{b.text}</pre>
  if (b.t === 'heading') return <p class="o-mh">{words(b.text)}</p>
  if (b.t === 'para') return <p>{words(b.text)}</p>
  if (b.t === 'table') {
    const [head = [], ...rows] = b.rows
    return (
      <div class="o-tablewrap" tabIndex={0}>
        <table>
          <thead><tr>{head.map((c, i) => <th key={i} scope="col">{words(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n}>{words(c)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    )
  }
  const items = b.items.map((x, i) => <li key={i} class={x.nested ? 'o-in' : undefined}>{words(x.text)}</li>)
  return b.start === null ? <ul>{items}</ul> : <ol start={b.start}>{items}</ol>
}

// the nodes are kept too, so a message that did not change is not drawn again
export const Prose: FunctionComponent<{ text: string }> = ({ text }) =>
  useMemo(() => <>{parseMarkdown(text).map((b, i) => <BlockView key={i} b={b} />)}</>, [text])
