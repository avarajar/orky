import { type FunctionComponent, type ComponentChildren } from 'preact'

export const PaneHeader: FunctionComponent<{ title: string; sub?: string; children?: ComponentChildren }> = ({ title, sub, children }) => (
  <div class="o-pg-panehead">
    <div class="o-pg-t">
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
    {children}
  </div>
)
