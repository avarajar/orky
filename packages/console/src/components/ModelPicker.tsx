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
