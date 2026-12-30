import { type FunctionComponent } from 'preact'
import { StateGlyph } from '@forge-dev/ui'

// a status dot; a thin wrapper over StateGlyph, live solid dots breathe
export const Dot: FunctionComponent<{ size?: number; color?: string; live?: boolean }> = ({
  size = 8, color, live,
}) => (
  <StateGlyph shape="solid" size={size} live={live} color={color ?? (live ? 'var(--state-work)' : 'var(--ink-3)')} />
)
