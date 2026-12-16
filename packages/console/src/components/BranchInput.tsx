import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { requestJson, errorText } from '../config/api.js'
import { branchesUrl, type BranchSuggestions } from '../config/branches.js'

let nextId = 0

// a branch typed by hand, with the project's matching origin branches suggested as it is typed; ↻ fetches origin first
export const BranchInput: FunctionComponent<{
  project: string
  value: string
  onInput: (value: string) => void
  placeholder?: string
  label: string
  onEnter?: () => void
}> = ({ project, value, onInput, placeholder, label, onEnter }) => {
  const [id] = useState(() => `branches-${++nextId}`)
  const [names, setNames] = useState<string[]>([])
  const [fetching, setFetching] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const asked = useRef(0)

  const suggest = async (query: string, fetch = false) => {
    const ticket = ++asked.current
    try {
      const res = await requestJson<BranchSuggestions>('GET', branchesUrl(project, query, fetch))
      if (ticket !== asked.current) return
      setNames(res.branches.map(b => b.name))
      setNote(res.fetchError ? `Could not fetch: ${res.fetchError}` : null)
    } catch (e) {
      if (ticket === asked.current) setNote(errorText(e))
    }
  }

  useEffect(() => {
    if (!project || !value.trim()) { setNames([]); return }
    const timer = setTimeout(() => { void suggest(value) }, 200)
    return () => clearTimeout(timer)
  }, [project, value])

  const refresh = async () => {
    setFetching(true)
    try { await suggest(value, true) } finally { setFetching(false) }
  }

  return (
    <div class="flex flex-col" style={{ gap: '4px' }}>
      <div class="flex items-center" style={{ gap: '6px' }}>
        <input class="field mono flex-1 min-w-0" style={{ fontSize: '12.5px' }} aria-label={label} list={id} value={value} placeholder={placeholder}
          autocomplete="off" spellcheck={false}
          onInput={(e) => onInput((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }} />
        <button type="button" class="cursor-pointer" title="Fetch origin's branches" aria-label="Fetch origin's branches" disabled={fetching || !project}
          style={{ height: '32px', width: '32px', flex: 'none', borderRadius: '8px', border: '1px solid var(--hair-2)', background: 'var(--card)', color: 'var(--ink-2)', opacity: fetching ? 0.5 : 1 }}
          onClick={() => { void refresh() }}>↻</button>
      </div>
      <datalist id={id}>{names.map(n => <option key={n} value={n} />)}</datalist>
      {note && <span style={{ fontSize: '11.5px', color: 'var(--state-err)' }}>{note}</span>}
    </div>
  )
}
