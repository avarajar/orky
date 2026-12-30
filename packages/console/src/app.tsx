import { render, type FunctionComponent } from 'preact'
import { useEffect } from 'preact/hooks'
import { ToastContainer } from '@forge-dev/ui'
import { AddModule } from './components/AddModule.js'
import { ConfirmActionHost } from './components/ConfirmAction.js'
import { VoiceCommand } from './components/VoiceCommand.js'
import { modulePage } from './config/pages.js'
import { addModuleOpen } from './hooks/useModules.js'
import { AllSessions } from './pages/AllSessions.js'
import { Home } from './pages/Home.js'
import { Project } from './pages/Project.js'
import { Session } from './pages/Session.js'
import { Dialogs } from './shell/Dialogs.js'
import { Intro } from './shell/Intro.js'
import { Dock } from './shell/Dock.js'
import { PageView } from './shell/PageView.js'
import { Sidebar } from './shell/Sidebar.js'
import { watchKeys } from './shell/keys.js'
import { go, hashOf, route, sideOpen, slim, small, toPage, toggleSide, type Route } from './state/nav.js'
import { watchEverything } from './state/watchers.js'
import './styles/theme.css'
import './styles/shell.css'
import './styles/home.css'
import './styles/project.css'
import './styles/session.css'
import './styles/pages.css'
import './styles/intro.css'
import 'virtual:uno.css'

const View: FunctionComponent<{ r: Route }> = ({ r }) => {
  switch (r.v) {
    case 'home': return <Home />
    case 'sessions': return <AllSessions />
    case 'project': return <Project key={r.id} id={r.id} />
    case 'session': return <Session key={r.id} id={r.id} />
    case 'page': return <PageView key={r.id} id={r.id} />
  }
}

const App: FunctionComponent = () => {
  const r = route.value
  const at = hashOf(r)
  useEffect(() => {
    watchEverything()
    return watchKeys()
  }, [])
  // a new place is announced and takes the keys unless you are typing somewhere
  useEffect(() => {
    if (document.activeElement === document.body) document.querySelector<HTMLElement>('.o-stage main')?.focus({ preventScroll: true })
    document.querySelector('.o-side .o-on')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  return (
    <div class={`o-app ${slim.value ? 'o-slim' : ''} ${sideOpen.value ? 'o-drawer' : ''}`}>
      <Sidebar />
      <div class="o-scrim" onClick={toggleSide} />
      <div class="o-stage">
        {!small.value && <Dock key="top" />}
        <View key="view" r={r} />
        {small.value && <Dock key="foot" />}
      </div>
      <Dialogs />
      <ConfirmActionHost />
      <VoiceCommand />
      {addModuleOpen.value && (
        <AddModule onClose={() => { addModuleOpen.value = false }} onInstalled={(m) => { if (m.view) go(toPage(modulePage(m.id))) }} />
      )}
      <ToastContainer />
      <Intro />
    </div>
  )
}

render(<App />, document.getElementById('app')!)
