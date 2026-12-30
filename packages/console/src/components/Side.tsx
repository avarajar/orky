import { type ComponentChildren, type FunctionComponent } from 'preact'

// a titled block of the session page's pane
export const Side: FunctionComponent<{ title: string; aside?: ComponentChildren; class?: string; children?: ComponentChildren }> = ({ title, aside, class: cls = '', children }) => (
  <section class={`o-blk ${cls}`}>
    <h2>{title}{typeof aside === 'string' ? <small>{aside}</small> : aside}</h2>
    {children}
  </section>
)
