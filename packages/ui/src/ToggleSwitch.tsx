import { type FunctionComponent } from 'preact'

interface ToggleSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}

export const ToggleSwitch: FunctionComponent<ToggleSwitchProps> = ({
  checked, onChange, label, disabled
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    class="ui-switch"
    onClick={() => !disabled && onChange(!checked)}
  />
)
