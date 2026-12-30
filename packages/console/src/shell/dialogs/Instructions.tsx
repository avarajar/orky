import { type FunctionComponent } from 'preact'
import { useState } from 'preact/hooks'
import { StartInstructions } from '../../components/StartInstructions.js'
import type { ScopeKind } from '../../config/startInstructions.js'
import { projectOfId } from '../../state/live.js'
import { dialog, type Dialog } from '../../state/nav.js'
import { Dlg } from '../Dlg.js'
import { Segment } from '../Segment.js'

const close = () => { dialog.value = null }

export const Instructions: FunctionComponent<{ d: Extract<Dialog, { type: 'instructions' }> }> = ({ d }) => {
  const project = d.kind === 'project' ? projectOfId(d.name) : undefined
  const [whose, setWhose] = useState<ScopeKind>(d.kind)
  const name = whose === d.kind ? d.name : project?.account ?? d.name
  return (
    <Dlg title={`Start instructions of ${name}`} class="o-ins" onClose={close}>
      <div class="o-dl">
        <h2>Start instructions</h2>
        {project && (
          <Segment label="Whose instructions" value={whose} onChange={id => setWhose(id as ScopeKind)} options={[{ id: 'project', label: project.title }, { id: 'account', label: `${project.account} account` }]} />
        )}
        <StartInstructions key={`${whose}/${name}`} kind={whose} name={name} title={whose === 'project' ? project?.title ?? name : name} onClose={close} />
      </div>
    </Dlg>
  )
}
