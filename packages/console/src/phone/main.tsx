import { render } from 'preact'
import { PhoneApp } from './PhoneApp.js'
import { trackedFetch } from './phoneApi.js'
import '../styles/theme.css'
import 'virtual:uno.css'
import './phone.css'

// every request of this page, the shared console code's too, notices a sleeping Mac and a revoked phone
window.fetch = trackedFetch(window.fetch.bind(window))

document.documentElement.setAttribute('data-theme', 'dark')
render(<PhoneApp />, document.getElementById('app')!)

// installable as a web app, and where push notifications land; the worker caches nothing
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/phone-sw.js', { scope: '/phone' }).catch(() => { /* plain page then */ })
}
