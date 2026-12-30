import { type FunctionComponent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { errorText, requestJson } from '../config/api.js'
import { Icon } from '../shell/Icon.js'
import { IconButton, Tag } from '../shell/pieces.js'
import { inputValue } from './Field.js'

interface Folder {
  path: string
  parent: string | null
  home: string
  isGitRepo: boolean
  entries: Array<{ name: string; path: string; isGitRepo: boolean }>
}

interface DirectoryPickerProps {
  // the folder picked, empty for none
  value: string
  onChange: (path: string, isGitRepo: boolean) => void
  // the folder it opens at when none is picked
  initialPath?: string
}

const short = (path: string, home: string) => (path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)

// walk the folders of this Mac or type a path; the one you open is the one you pick
export const DirectoryPicker: FunctionComponent<DirectoryPickerProps> = ({ value, onChange, initialPath = '~' }) => {
  const [at, setAt] = useState<Folder | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const asked = useRef(0)
  const list = useRef<HTMLUListElement>(null)

  const open = async (path: string, pick = true) => {
    const ticket = ++asked.current
    const fromList = Boolean(list.current?.contains(document.activeElement))
    setReading(true)
    try {
      const next = await requestJson<Folder>('GET', `/api/cw/browse-dirs?path=${encodeURIComponent(path.trim() || '~')}`)
      if (ticket !== asked.current) return
      setAt(next)
      setTyped(null)
      setError('')
      list.current?.scrollTo(0, 0)
      // the folder you pressed is gone from the list, so the keys go to the first of the new ones
      if (fromList) setTimeout(() => (list.current?.querySelector('button') ?? list.current)?.focus())
      if (pick) onChange(next.path, next.isGitRepo)
    } catch (err) {
      if (ticket === asked.current) setError(errorText(err))
    } finally {
      if (ticket === asked.current) setReading(false)
    }
  }
  useEffect(() => {
    void open(value || initialPath, false)
    return () => { asked.current++ }
  }, [])

  const here = at ? short(at.path, at.home) : ''
  const picked = Boolean(at && value === at.path)
  const go = () => { if (typed !== null && typed !== here) void open(typed) }
  return (
    <div class="o-walk" aria-busy={reading}>
      <div class="o-wh">
        <IconButton icon="up" label="Up one folder" disabled={!at?.parent || reading} onClick={() => { if (at?.parent) void open(at.parent) }} />
        <input class="o-mono o-path" aria-label="Folder path" spellcheck={false} autocomplete="off" value={typed ?? here} placeholder={reading ? 'Reading' : '~/'}
          onInput={e => setTyped(inputValue(e))} onBlur={go}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go() } }} />
        {at?.isGitRepo && <Tag token="--green">Git</Tag>}
        {picked
          ? <span class="o-picked"><Icon name="check" /><span class="o-sr">This folder is picked</span></span>
          : at && <button type="button" class="o-txt" disabled={reading} onClick={() => onChange(at.path, at.isGitRepo)}>Pick</button>}
      </div>
      {error && <p class="o-sub o-bad" role="alert">{error}</p>}
      <ul class="o-wl" ref={list} tabIndex={-1}>
        {at?.entries.map(e => (
          <li key={e.path}><button type="button" onClick={() => { void open(e.path) }}><span class="o-cut">{e.name}</span>{e.isGitRepo && <Tag token="--green">Git</Tag>}</button></li>
        ))}
        {at && !at.entries.length && <li class="o-sub">No folders inside</li>}
      </ul>
      {value && !picked && <p class="o-sub o-mono o-chosen">Picked: {at ? short(value, at.home) : value}</p>}
      {value && <button type="button" class="o-txt o-clear" onClick={() => onChange('', false)}>Pick none</button>}
    </div>
  )
}
