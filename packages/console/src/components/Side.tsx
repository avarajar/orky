import { type FunctionComponent, type ComponentChildren } from 'preact'

// a titled block of the session page's right panel
export const Side: FunctionComponent<{ title: string; aside?: ComponentChildren; children: ComponentChildren }> = ({ title, aside, children }) => (
  <section>
    <h2 class="flex items-center" style={{ font: '600 14px/1 var(--serif)', letterSpacing: '-0.01em', marginBottom: '10px', gap: '8px' }}>
      {title}<span class="flex-1" /><span style={{ font: '400 12px/1 var(--font)', letterSpacing: 0 }}>{aside}</span>
    </h2>
    {children}
  </section>
)
