import { render } from 'preact'
import { PhoneApp } from './PhoneApp.js'
import '../styles/theme.css'
import 'virtual:uno.css'
import './phone.css'

document.documentElement.setAttribute('data-theme', 'dark')
render(<PhoneApp />, document.getElementById('app')!)

// installable as a web app; the worker caches nothing (push handlers come with notifications)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/phone-sw.js', { scope: '/phone' }).catch(() => { /* plain page then */ })
}
