import { type FunctionComponent } from 'preact'
import type { FoundPullRequest } from '@forge-dev/core'
import { prFacts, prStateColor } from '../config/review.js'

// a task's or a review's pull requests: number and title linked to GitHub, then base, state, checks, review and author
export const PullRequests: FunctionComponent<{ prs: FoundPullRequest[] }> = ({ prs }) => (
  <div class="flex flex-col" style={{ gap: '8px' }}>
    {prs.map(p => (
      <a key={p.number} href={p.url} target="_blank" rel="noopener noreferrer" class="flex flex-col min-w-0 hover:opacity-80" style={{ gap: '2px', color: 'var(--ink)', textDecoration: 'none' }}>
        <span class="flex items-baseline min-w-0" style={{ gap: '6px', fontSize: '12.5px' }}>
          <span class="mono shrink-0" style={{ color: prStateColor(p), fontWeight: 600 }}>#{p.number}</span>
          <span class="truncate" title={p.title}>{p.title || 'Untitled'}</span>
        </span>
        <span class="truncate" style={{ fontSize: '11.5px', color: 'var(--ink-2)' }}>{prFacts(p)}</span>
      </a>
    ))}
  </div>
)
