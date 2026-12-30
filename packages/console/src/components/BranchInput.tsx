import type { FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { requestJson, errorText } from '../config/api.js'
import { branchesUrl, cleanBranch, type BranchSuggestions } from '../config/branches.js'
import { IconButton } from '../shell/pieces.js'

const SHOWN = 8

// a branch typed by hand, with origin's matching branches under it; the arrows fetch origin first
export const BranchInput: FunctionComponent<{
  project: string
  value: string
  onInput: (value: string) => void
  placeholder?: string
  label: string
  // a suggestion was pressed; without it a press only fills the field
  onPick?: (value: string) => void
  onEnter?: () => void
}> = ({ project, value, onInput, placeholder, label, onPick, onEnter }) => {
  const [names, setNames] = useState<string[]>([])
  const [fetching, setFetching] = useState(false)
  const [note, setNote] = useState('')
  const asked = useRef(0)

  const suggest = async (query: string, fetch = false) => {
    const ticket = ++asked.current
    try {
      const res = await requestJson<BranchSuggestions>('GET', branchesUrl(project, query, fetch))
      if (ticket !== asked.current) return
      setNames(res.branches.map(b => b.name))
      setNote(res.fetchError ? `Could not fetch: ${res.fetchError}`
        : query.trim() && !res.branches.length ? 'No branch in origin matches'
        : fetch && !query.trim() ? 'Branches are up to date' : '')
    } catch (e) {
      if (ticket === asked.current) setNote(errorText(e))
    }
  }

  useEffect(() => {
    asked.current++
    if (!project || !value.trim()) { setNames([]); setNote(''); return }
    const timer = setTimeout(() => { void suggest(value) }, 200)
    return () => clearTimeout(timer)
  }, [project, value])

  const refresh = async () => {
    setFetching(true)
    try { await suggest(value, true) } finally { setFetching(false) }
  }

  const shown = names.filter(n => n !== cleanBranch(value)).slice(0, SHOWN)
  return (
    <div class="o-brb">
      <div class="o-brf">
        <input class="o-field o-mono" aria-label={label} value={value} placeholder={placeholder} autocomplete="off" spellcheck={false}
          onInput={(e) => onInput(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }} />
        <IconButton icon="loop" label="Fetch the branches from origin" disabled={fetching || !project} aria-busy={fetching} onClick={() => { void refresh() }} />
      </div>
      {shown.length > 0 && (
        <div class="o-pills" role="group" aria-label="Branches in origin">
          {shown.map(n => <button key={n} type="button" class="o-pill o-mono" onClick={() => (onPick ?? onInput)(n)}>{n}</button>)}
        </div>
      )}
      <p class="o-sub" role="status" hidden={!note}>{note}</p>
    </div>
  )
}
