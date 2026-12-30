import { render } from 'preact'
import { PhoneApp } from './PhoneApp.js'
import { trackedFetch } from './phoneApi.js'
import { followKeyboard } from './viewport.js'
import '../styles/theme.css'
import '../styles/shell.css'
import 'virtual:uno.css'
import './phone.css'

// every request of this page, the shared console code's too, notices a sleeping Mac and a revoked phone
window.fetch = trackedFetch(window.fetch.bind(window))

// the phone has no switch of its own: phone.html picks the system's theme before the first paint, this follows it
const light = window.matchMedia('(prefers-color-scheme: light)')
const paint = () => document.documentElement.setAttribute('data-theme', light.matches ? 'light' : 'dark')
paint()
light.addEventListener('change', paint)
followKeyboard()

render(<PhoneApp />, document.getElementById('app')!)

// installable as a web app, and where push notifications land; the worker caches nothing
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/phone-sw.js', { scope: '/phone' }).catch(() => { /* plain page then */ })
}
