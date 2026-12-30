import { type FunctionComponent } from 'preact'
import { useMemo } from 'preact/hooks'
import { Combobox } from './Combobox.js'
import { useModels } from '../hooks/useModels.js'
import { modelOptions } from '../config/models.js'

interface ModelPickerProps {
  account: string
  harness: string
  // the account's own model on this harness, which Default runs
  accountModel: string | null
  value: string
  onChange: (model: string) => void
  size?: 'sm' | 'md'
  width?: string
}

// Default stays the default; the list comes from the harness itself and any name can be typed
export const ModelPicker: FunctionComponent<ModelPickerProps> = ({ account, harness, accountModel, value, onChange, size = 'sm', width }) => {
  const list = useModels(account, harness)
  const options = useMemo(() => modelOptions(list, accountModel), [list, accountModel])
  return (
    <span title={list?.detail ? `Could not read the model list: ${list.detail}` : undefined}>
      <Combobox label="Model" size={size} width={width} allowCustom value={value} onChange={onChange} options={options} />
    </span>
  )
}

const TYPE_ONE = '__type'

// the same list as a plain select, for the composer; onType opens the field for a name that is not in it
export const ModelSelect: FunctionComponent<Omit<ModelPickerProps, 'size' | 'width'> & { picked: boolean; onType: () => void }> = ({ account, harness, accountModel, value, picked, onChange, onType }) => {
  const list = useModels(account, harness)
  const options = useMemo(() => modelOptions(list, accountModel), [list, accountModel])
  const groups = [...new Set(options.map(o => o.group ?? ''))]
  const typed = value && !options.some(o => o.value === value)
  return (
    <select class={`o-pick ${picked ? 'o-set' : ''}`} aria-label="Model" title={list?.detail ? `Could not read the model list: ${list.detail}` : 'Model'} value={value}
      onChange={(e) => {
        const next = e.currentTarget.value
        if (next !== TYPE_ONE) return onChange(next)
        e.currentTarget.value = value
        onType()
      }}>
      {typed && <option value={value}>{value}</option>}
      {groups.map((g) => {
        const own = options.filter(o => (o.group ?? '') === g).map(o => <option key={o.value} value={o.value}>{o.value ? o.label : o.label.replace(/^Default( · )?/, (_, dot: string) => (dot ? 'Default, ' : 'Default model'))}</option>)
        return g ? <optgroup key={g} label={g}>{own}</optgroup> : own
      })}
      <option value={TYPE_ONE}>Another model</option>
    </select>
  )
}
