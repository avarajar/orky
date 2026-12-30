import { type FunctionComponent } from 'preact'

interface StatusCardProps {
  icon: string
  label: string
  value: string | number
  trend?: string
  status: 'good' | 'warn' | 'bad' | 'neutral'
}

const statusColors = {
  good: 'var(--green)',
  warn: 'var(--orange)',
  bad: 'var(--red)',
  neutral: 'var(--ink-3)'
}

const STATUS_WORD = { good: 'Good', warn: 'Needs a look', bad: 'Bad', neutral: 'No status' }

export const StatusCard: FunctionComponent<StatusCardProps> = ({
  icon, label, value, trend, status
}) => {
  return (
    <div class="ui-group" style={{ padding: '14px 18px' }}>
      <div class="flex items-center gap-2" style={{ fontSize: '13px', color: 'var(--ink-2)' }}>
        <span aria-hidden="true">{icon}</span>
        <span class="flex-1">{label}</span>
        <span title={STATUS_WORD[status]} role="img" aria-label={STATUS_WORD[status]} style={{ width: '8px', height: '8px', borderRadius: '50%', background: statusColors[status] }} />
      </div>
      <div class="num" style={{ fontSize: '24px', lineHeight: '30px', fontWeight: 600, letterSpacing: '-0.018em', marginTop: '4px' }}>{value}</div>
      {trend && (
        <div class="num" style={{ fontSize: '13px', marginTop: '2px', color: trend.startsWith('-') ? 'var(--red)' : 'var(--green)' }}>{trend}</div>
      )}
    </div>
  )
}
