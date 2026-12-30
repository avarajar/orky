import { type FunctionComponent } from 'preact'
import { dialog, type Dialog } from '../state/nav.js'
import { Actions } from './dialogs/Actions.js'
import { AddProject } from './dialogs/AddProject.js'
import { Agent } from './dialogs/Agent.js'
import { Done } from './dialogs/Done.js'
import { Instructions } from './dialogs/Instructions.js'
import { Limits } from './dialogs/Limits.js'
import { Look } from './dialogs/Look.js'
import { PagesMenu } from './dialogs/PagesMenu.js'
import { Palette } from './dialogs/Palette.js'
import { Setup } from './dialogs/Setup.js'

const Open: FunctionComponent<{ d: Dialog }> = ({ d }) => {
  switch (d.type) {
    case 'palette': return <Palette d={d} />
    case 'menu': return <PagesMenu />
    case 'limits': return <Limits />
    case 'actions': return <Actions d={d} />
    case 'setup': return <Setup d={d} />
    case 'instructions': return <Instructions d={d} />
    case 'done': return <Done d={d} />
    case 'agent': return <Agent d={d} />
    case 'add-project': return <AddProject d={d} />
    case 'look': return <Look d={d} />
  }
}

// one at a time; a different one starts afresh
export const Dialogs: FunctionComponent = () => {
  const d = dialog.value
  return d && <Open key={d.type} d={d} />
}
