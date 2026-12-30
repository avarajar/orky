import { type FunctionComponent, type ComponentChildren } from 'preact'

// a page's one title, on the same column as what follows; the sheet's bar repeats it once it scrolls away
export const PageHeader: FunctionComponent<{
  title: ComponentChildren
  subtitle?: ComponentChildren
  children?: ComponentChildren
  wide?: boolean
}> = ({ title, subtitle, children, wide }) => (
  <header class={`o-pg-head ${wide ? 'o-pg-wide' : ''}`}>
    <div class="o-pg-name">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
    {children && <div class="o-pg-acts">{children}</div>}
  </header>
)
