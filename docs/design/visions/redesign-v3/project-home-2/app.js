'use strict'
{
const D = window.ORKY
const $ = (q, el = document) => el.querySelector(q)

/* ---------- drawing ---------- */
const h = (tag, props, ...kids) => {
  const el = document.createElement(tag)
  if (tag === 'button') el.type = 'button'
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'k') el.dataset.k = v
    else if (k === 'svg') el.innerHTML = v // only the constant drawings below
    else if (k === 'value' || k === 'checked' || k.startsWith('on')) el[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false && c !== '') el.append(c)
  return el
}
const P = {
  up: '<path d="M12 19V6M6.500 11 12 5.500 17.500 11"/>', home: '<path d="M4.500 11 12 4.500 19.500 11v8.500h-5.300v-5.300H9.800v5.300H4.500z"/>', menu: '<path d="M4 5h16v14H4zM9.500 5v14"/>', lock: '<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>', ret: '<path d="M9 7 4.500 11.500 9 16M5 11.500h9a5.500 5.500 0 0 1 5.500 5.500v1"/>',
  bell: '<path d="M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5zM10 20.500h4"/>', mic: '<path d="M9.500 6.500a2.500 2.500 0 0 1 5 0v5a2.500 2.500 0 0 1-5 0zM6 11.500a6 6 0 0 0 12 0M12 17.500V20.500"/>', gear: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  all: '<path d="M4 6h5v5H4zM4 14h5v5H4zM12.5 7.5H20M12.5 16.5H20"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.6-4.6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  moon: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z"/>', widen: '<path d="M4 5h16v14H4zM9.5 5v14M13.5 9.5 16 12l-2.500 2.500"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  capture: '<path d="M4 5h16v14H4z"/><circle cx="9" cy="10" r="1.600"/><path d="m5 18 5-4.500 3 2.500 3-3 4 4"/>', note: '<path d="M5 6h14M5 11h14M5 16h8"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>', figma: '<path d="M4 4h7v16H4zM14 4h6v9h-6zM14 16h6v4h-6z"/>', notion: '<path d="M5 4h14v16H5zM9 9h6M9 13h6"/>',
  branch: '<circle cx="7" cy="5.500" r="2"/><circle cx="7" cy="18.500" r="2"/><circle cx="17" cy="8.500" r="2"/><path d="M7 7.500v9M17 10.500c0 3.500-10 2-10 6"/>',
  pr: '<circle cx="7" cy="5.500" r="2"/><circle cx="7" cy="18.500" r="2"/><circle cx="17" cy="18.500" r="2"/><path d="M7 7.500v9M17 16.500V9a3.500 3.500 0 0 0-3.500-3.500H11M13 3l-2.500 2.500L13 8"/>',
  db: '<ellipse cx="12" cy="6" rx="7" ry="2.800"/><path d="M5 6v12c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800V6M5 12c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800"/>',
  term: '<path d="m5 7 5 5-5 5M12.500 17H19"/>', diff: '<path d="M12 4v9M7.500 8.500h9M7.500 18h9"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  noread: '<path d="M4 4l16 16M9.500 6.600A9 9 0 0 1 12 6.200c5 0 8 5.800 8 5.800a14 14 0 0 1-2.600 3.200M6.300 8.300A14 14 0 0 0 4 12s3 5.800 8 5.800c1.100 0 2.100-.3 3-.7"/>',
  again: '<path d="M19 12a7 7 0 1 1-2.100-5M19 4v4h-4"/>', clip: '<path d="m18.500 11.500-6.700 6.700a4 4 0 0 1-5.700-5.700l7-7a2.700 2.700 0 0 1 3.800 3.800l-6.900 6.900a1.300 1.300 0 0 1-1.900-1.900l6.200-6.200"/>',
  back: '<path d="m14.500 6-6 6 6 6"/>', down: '<path d="m6 9.500 6 6 6-6"/>', talk: '<path d="M4 5h16v11H11l-4.500 4v-4H4z"/>', build: '<path d="m8.500 7-5 5 5 5M15.500 7l5 5-5 5"/>',
  brief: '<path d="M6 3h12v18H6zM9.500 8h5M9.500 12h5"/>', spin: '<path d="M12 4a8 8 0 1 0 8 8"/>', full: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>', info: '<path d="M4 7h6M14 7h6M4 12h10M18 12h2M4 17h3M11 17h9"/>', pages: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>', open: '<path d="M5 12h13M13 7l5 5-5 5"/>',
}
const ico = (n, cls = '') => { const s = document.createElement('span'); s.innerHTML = `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`; return s.firstChild }
// a state is a shape first, then a colour
const SHAPE = {
  permission: '<path d="M7 .8 13.200 7 7 13.200.8 7z" fill="currentColor"/>',
  question: '<path d="M7 1a5.600 5.200 0 0 1 0 10.400c-.6 0-1.200-.1-1.700-.2L2.300 13l.4-3A5.200 5.200 0 0 1 7 1Z" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/>',
  error: '<path d="m2.500 2.500 9 9M11.500 2.500l-9 9" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/>',
  unread: '<circle cx="7" cy="7" r="6.400" fill="currentColor"/><path d="m4.200 7.300 2 2 3.700-4.200" fill="none" stroke="var(--knock)" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/>',
  working: '<circle class="live" cx="7" cy="7" r="5" fill="currentColor"/>', idle: '<circle cx="7" cy="7" r="4.300" fill="none" stroke="currentColor" stroke-width="1.500"/>',
  done: '<path d="m3 7.500 2.700 2.700L11 4.500" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/>',
}
const WORD = { permission: 'Asks permission', question: 'Asks a question', error: 'Stopped on an error', unread: 'Ready for you', working: 'Working', idle: 'Quiet', done: 'Done' }
const glyph = st => { const s = document.createElement('span'); s.innerHTML = `<svg class="g st-${st}" viewBox="0 0 14 14" aria-hidden="true">${SHAPE[st]}</svg>`; return s.firstChild }
const MARK = '<svg width="26" height="26" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="of" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C3B1FF"/><stop offset="1" stop-color="#86A4FF"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="#161A3D"/><circle cx="32" cy="38" r="15" fill="none" stroke="url(#of)" stroke-width="7"/><path d="M23 27C28 22 31 16 40 7c-4 7-4 14 1 19-5-2.500-12-2.500-18 1Z" fill="url(#of)"/><path d="M29 33c4-3.500 11-2.500 11.500 2.500.5 4.500-4.500 5-8 3-2.500-1.500-4-3-3.500-5.500Z" fill="#EEF0FF"/></svg>'
const SHOTS = {
  m2: '<svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice"><rect width="300" height="200" fill="#8f8a7c"/><g transform="rotate(-3 150 110)"><rect x="52" y="14" width="196" height="230" fill="#f3efe3"/><rect x="66" y="28" width="86" height="9" fill="#4a4a52"/><rect x="190" y="26" width="44" height="14" fill="none" stroke="#777" /><g stroke="#a9a596"><path d="M66 58h168M66 78h168M66 98h168M66 118h100M66 138h100M66 158h100M66 178h168"/></g><rect x="176" y="106" width="58" height="60" fill="none" stroke="#777"/><g stroke="#2b4fae" stroke-width="2" fill="none" stroke-linecap="round"><path d="M70 54c8-8 10 4 18-4s10 5 22-2 14 4 26-1M70 74c10-7 14 4 24-3s16 3 34-2 20 3 34-1M70 94c6-6 12 3 20-3s22 4 30-2M70 114c10-6 16 4 28-2s18 3 34-2M182 156l14-26 12 16 8-10 12 20"/></g><path d="M66 130h9v9h-9zM66 150h9v9h-9z" fill="#f3efe3" stroke="#555"/><path d="m67 134 3 4 7-10" stroke="#b03a3a" stroke-width="2" fill="none"/></g></svg>',
  m3: '<svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice"><rect width="300" height="200" fill="#d8dde2"/><rect x="82" y="16" width="136" height="230" rx="16" fill="#fff"/><rect x="82" y="16" width="136" height="38" rx="16" fill="#e07b39"/><rect x="82" y="40" width="136" height="14" fill="#e07b39"/><rect x="96" y="33" width="58" height="8" rx="2" fill="#fff"/><g fill="#cfd5da"><path d="M96 66h26v26H96zM96 102h26v26H96zM96 138h26v26H96zM96 174h26v26H96z"/></g><g fill="#5b6670"><path d="M130 69h62v6h-62zM130 105h50v6h-50zM130 141h68v6h-68zM130 177h44v6h-44z"/></g><g fill="#b4bcc3"><path d="M130 81h40v5h-40zM130 117h58v5h-58zM130 153h36v5h-36z"/></g><circle cx="196" cy="176" r="15" fill="#e07b39"/><path d="M196 169v14M189 176h14" stroke="#fff" stroke-width="2.500"/></svg>',
  m4: '<svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice"><rect width="300" height="200" fill="#1f2433"/><g><rect x="22" y="28" width="76" height="150" rx="9" fill="#f7f8f2"/><rect x="112" y="28" width="76" height="150" rx="9" fill="#f7f8f2"/><rect x="202" y="28" width="76" height="150" rx="9" fill="#f7f8f2"/><rect x="29" y="38" width="62" height="70" rx="5" fill="#7f9d3a"/><path d="m29 100 20-24 16 16 10-9 16 17v3a5 5 0 0 1-5 5H34a5 5 0 0 1-5-5z" fill="#4d6420"/><rect x="29" y="116" width="44" height="6" fill="#333"/><rect x="29" y="128" width="58" height="4" fill="#aaa"/><rect x="29" y="152" width="62" height="18" rx="6" fill="#c6e465"/><path d="M119 38h30v30h-30zM153 38h28v30h-28zM119 72h30v30h-30z" fill="#b9c79a"/><rect x="153" y="72" width="28" height="30" fill="#dfe5cd"/><path d="M167 80v14M160 87h14" stroke="#4d6420" stroke-width="2"/><rect x="119" y="112" width="50" height="6" fill="#333"/><rect x="119" y="124" width="62" height="4" fill="#aaa"/><rect x="119" y="152" width="62" height="18" rx="6" fill="#c6e465"/><circle cx="240" cy="78" r="22" fill="#c6e465"/><path d="m230 78 7 8 13-15" stroke="#1f2433" stroke-width="4" fill="none"/><rect x="216" y="112" width="48" height="6" fill="#333"/><rect x="222" y="124" width="36" height="4" fill="#aaa"/></g></svg>',
}

const FREE = {
  m3: SHOTS.m3.replace('viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice"', 'viewBox="82 16 136 196"').replace('<rect width="300" height="200" fill="#d8dde2"/>', ''),
  m4: '<svg viewBox="20 24 260 158"><g><rect x="22" y="28" width="76" height="150" rx="9" fill="#f7f8f2"/><rect x="112" y="28" width="76" height="150" rx="9" fill="#f7f8f2"/><rect x="202" y="28" width="76" height="150" rx="9" fill="#f7f8f2"/><rect x="29" y="38" width="62" height="70" rx="5" fill="#7f9d3a"/><path d="m29 100 20-24 16 16 10-9 16 17v3a5 5 0 0 1-5 5H34a5 5 0 0 1-5-5z" fill="#4d6420"/><rect x="29" y="116" width="44" height="6" fill="#333"/><rect x="29" y="128" width="58" height="4" fill="#aaa"/><rect x="29" y="152" width="62" height="18" rx="6" fill="#c6e465"/><path d="M119 38h30v30h-30zM153 38h28v30h-28zM119 72h30v30h-30z" fill="#b9c79a"/><rect x="153" y="72" width="28" height="30" fill="#dfe5cd"/><path d="M167 80v14M160 87h14" stroke="#4d6420" stroke-width="2"/><rect x="119" y="112" width="50" height="6" fill="#333"/><rect x="119" y="124" width="62" height="4" fill="#aaa"/><rect x="119" y="152" width="62" height="18" rx="6" fill="#c6e465"/><circle cx="240" cy="78" r="22" fill="#c6e465"/><path d="m230 78 7 8 13-15" stroke="#1f2433" stroke-width="4" fill="none"/><rect x="216" y="112" width="48" height="6" fill="#333"/><rect x="222" y="124" width="36" height="4" fill="#aaa"/></g></svg>',
}

/* ---------- state: everything is simulated here ---------- */
const DAYS = { now: 0, '2 h': 0, '5 h': 0, yesterday: 1, '2 d': 2, '3 d': 3, '5 d': 5, '8 d': 8, '12 d': 12, '3 wk': 21, '5 wk': 35, '2 mo': 60, '3 mo': 90 }
const days = s => DAYS[s.since] ?? 0
const nice = id => { const t = id.replace(/-/g, ' '); return t[0].toUpperCase() + t.slice(1) }
let data = {
  projects: D.projects.map(p => ({ ...p, title: nice(p.id), body: '', out: '', material: [], decisions: [], env: p.repo !== null })),
  sessions: D.sessions.map(s => ({ ...s, state: s.says === 'Stopped halfway' ? 'error' : s.state, old: /-\d+$/.test(s.id) })),
  talk: structuredClone(D.talk),
  updates: structuredClone(window.ORKY_TODAY.updates), sources: structuredClone(window.ORKY_TODAY.sources), agents: Object.fromEntries(Object.entries(structuredClone(window.ORKY_TODAY.subagents)).map(([k, l]) => [k, l.map(a => ({ ...a, step: 0 }))])), tools: {},
}
Object.assign(data.projects.find(p => p.id === 'field-notes'), { title: D.brief.title, goal: D.brief.goal, body: D.brief.body.join('\n\n'), out: D.brief.out, material: structuredClone(D.material), decisions: structuredClone(D.decisions).sort((a, b) => days({ since: a.at }) - days({ since: b.at })) })
const ui = { route: { v: 'start' }, slim: false, side: false, front: null, back: null, dock: [], open: null, comp: {}, add: {}, q: '', filter: 'all', sel: new Set(), openQuiet: new Set(), pane: null, paneOpen: true, full: false, confirm: null, age: 2, dialog: null, draft: null, peek: false, paste: null, pin: null, term: {}, fresh: null, n: 1, checked: 1, checking: null, older: false, plug: null, note: null, kept: {}, lit: null, listen: null }

const proj = id => (ui.draft && ui.draft.id === id ? ui.draft : data.projects.find(p => p.id === id))
const sess = id => data.sessions.find(s => s.id === id)
const of = id => data.sessions.filter(s => s.project === id && !s.archived)
const NEED = ['permission', 'question', 'error']
const needs = s => NEED.includes(s.state) && !s.old
const group = s => (needs(s) ? 'need' : s.state === 'working' ? 'work' : s.state === 'unread' ? 'ready' : 'quiet')
const GROUPS = [['need', 'Waiting on you'], ['work', 'Working'], ['ready', 'Ready for you'], ['quiet', 'Quiet']]
const rank = p => Math.min(...['need', 'ready', 'work', 'quiet'].map((g, i) => (of(p.id).some(s => group(s) === g) ? i : 9)))
const patch = (id, o) => Object.assign(sess(id) || {}, o)
const talkOf = s => {
  if (data.talk[s.id]) return data.talk[s.id]
  const t = [{ role: 'you', at: '', text: s.ticket ? `${s.title}. ${s.ticket}.` : s.title }]
  if (s.add) t.push({ role: 'tools', text: `Edited ${s.files} files, +${s.add} -${s.del}`, took: '' })
  t.push({ role: 'agent', at: '', text: s.says === 'Answered' ? 'Answered. What came out of it is in the brief and the decisions.' : s.says === 'Stopped halfway' ? 'I stopped before finishing. Write to me and I will carry on from here.' : `${s.says}.` })
  return (data.talk[s.id] = t)
}
const later = (ms, fn) => setTimeout(() => { fn(); render() }, ms)
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`
const hueOf = name => { let x = 0; for (const c of name) x = (x * 31 + c.charCodeAt(0)) >>> 0; return (x % 6) + 1 }
const initials = id => { const w = id.split(/[-\s]+/).filter(Boolean); return ((w[0] || '?')[0] + (w[1] ? w[1][0] : (w[0] || '')[1] || '')).toUpperCase() }

/* ---------- moving around ---------- */
const HASH = { session: { v: 'session', id: 's1' }, codex: { v: 'session', id: 's5' }, project: { v: 'project', id: 'field-notes' }, 'new-project': { v: 'new' }, 'link-repo': { v: 'project', id: 'field-notes', link: true }, sessions: { v: 'sessions' }, accounts: { v: 'page', id: 'Accounts' }, start: { v: 'start' } }
const parse = raw => {
  let x = raw.replace(/^#/, ''); try { x = decodeURIComponent(x) } catch { /* a broken link opens the start */ }
  if (HASH[x]) return { ...HASH[x] }
  const [a, ...b] = x.split('/'); const id = b.join('/')
  if (a === 'p' && proj(id)) return { v: 'project', id }
  if (a === 's' && sess(id)) return { v: 'session', id }
  if (a === 'page' && [...D.pages, ...D.modules].includes(id)) return { v: 'page', id }
  return { v: 'start' }
}
let current = null
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const narrow = matchMedia('(max-width: 1240px)')
const apply = (raw, after, jump) => {
  current = raw
  const was = ui.route, r = parse(raw)
  if (r.v === 'start' && was.v !== 'start') ui.front = null
  if (r.v === 'new' && !ui.draft) ui.draft = { id: '', draft: true, title: '', goal: '', body: '', out: '', material: [], decisions: [], repo: null, account: 'personal', hue: 0, start: 'idea', where: '' }
  if (r.v !== 'new') ui.draft = null
  if (r.v === 'session') { if (was.id !== r.id) { ui.pane = null; ui.full = false; ui.paneOpen = !narrow.matches && hasWork(sess(r.id)) } }
  ui.route = r; ui.confirm = null; ui.side = false; ui.paste = null; ui.open = null; ui.plug = null; ui.note = null; if (!jump) ui.back = null
  ui.dialog = null
  if (r.link && !proj(r.id).repo) openLink(r.id)
  render(true); renderOver()
  if (after) after()
}
// a change of plane is drawn as one movement: the card you opened is the card you arrive at
const glide = fn => {
  if (!document.startViewTransition || calm.matches || document.hidden) return fn()
  const t = document.startViewTransition(fn); for (const p of [t.ready, t.finished, t.updateCallbackDone]) p.catch(() => {})
}
const go = (to, after, { move, jump } = {}) => {
  const raw = '#' + to
  const run = () => { apply(raw, after, jump); try { if (location.hash !== raw) location.hash = to } catch { /* a frame may refuse; the page has moved already */ } }
  move ? glide(run) : run()
}
addEventListener('hashchange', () => { if (location.hash !== current) apply(location.hash || '#start') })
const homeOf = id => (id === 'field-notes' ? 'project' : 'p/' + id)
const sessTo = id => (id === 's1' ? 'session' : id === 's5' ? 'codex' : 's/' + id)

let toastT
const toast = (text, undo) => {
  clearTimeout(toastT)
  $('#toast').replaceChildren(h('div', {}, text, undo && h('button', { onclick: () => { undo(); $('#toast').replaceChildren(); render() } }, 'Undo')))
  toastT = setTimeout(() => $('#toast').replaceChildren(), undo ? 9000 : 4000)
}

/* ---------- what happens when you act ---------- */
const answerPermission = (id, choice) => {
  const s = sess(id), t = talkOf(s), i = t.findIndex(m => m.role === 'ask'); if (i < 0) return
  const cmd = t[i].command
  if (choice === 'Deny') {
    t[i] = { role: 'did', text: 'You said no to', code: cmd, no: true }
    t.push({ role: 'agent', at: 'now', text: 'Not run. The two files are changed but not committed. What should I do instead?' })
    patch(id, { state: 'question', since: 'now', says: 'Not run. What should it do instead?' }); render(); return
  }
  t[i] = { role: 'did', text: choice === 'Allow' ? 'You allowed' : 'You allowed, for this whole session,', code: cmd }
  const run = { role: 'tools', text: 'Running the date picker tests in WebKit', took: '', live: true }; t.push(run)
  patch(id, { state: 'working', since: 'now', says: 'Running the date picker tests in WebKit' }); render()
  later(2200, () => {
    run.live = false; run.text = 'Ran the date picker tests in WebKit, all passed'; run.took = '2 s'
    t.push({ role: 'agent', at: 'now', text: 'The tests pass in WebKit and the focus stays inside the picker. Both files are committed on task/atl-311. I have not opened a pull request.' })
    patch(id, { state: 'unread', since: 'now', says: 'Tests pass in WebKit. Committed, no pull request yet', canPr: true })
  })
}
const REPLY = ['One owner per site, then. A site carries its notes and photos, and a handover moves the whole site to the next inspector. No two devices ever hold the same note, so nothing can conflict.', 'Then every field needs a rule for two edits. I will list the fields and the rule I would give each one, so you can see the cost before you commit to it.', 'Then a note edited twice keeps both versions, and the inspector picks one when signal returns. The list needs a mark for notes with two versions.']
const answerQuestion = (id, i, typed) => {
  const s = sess(id), t = talkOf(s), at = t.findIndex(m => m.role === 'question'), q = t[at]; if (!q) return
  const label = typed || q.options[i].label
  t[at] = { role: 'did', text: q.text, answer: label }
  patch(id, { state: 'working', since: 'now', says: `Working with your answer: ${label}` }); render()
  later(1700, () => {
    t.push({ role: 'agent', at: 'now', text: typed ? `Understood: ${typed}. I will write the storage plan around that.` : REPLY[i], keep: typed || `${q.text.includes('same note') ? 'Two inspectors editing the same note: ' : ''}${label[0].toLowerCase()}${label.slice(1)}` })
    patch(id, { state: 'unread', since: 'now', says: `Storage plan follows your answer: ${label}` })
  })
}
const say = (id, text) => {
  const s = sess(id), t = talkOf(s)
  if (t.some(m => m.role === 'question')) return answerQuestion(id, 0, text)
  const ask = t.findIndex(m => m.role === 'ask'); if (ask >= 0) t[ask] = { role: 'did', text: 'You wrote instead of allowing', code: t[ask].command, no: true }
  t.push({ role: 'you', at: 'now', text }); patch(id, { state: 'working', since: 'now', says: 'Reading your message', old: false }); s.extra = (s.extra || '') + `\n> ${text}\n\n• Reading your message\n`; render()
  later(1600, () => {
    t.push({ role: 'agent', at: 'now', text: 'Noted. I have added it to what I am doing, and the work so far still holds.' })
    s.extra += '\n• Noted. The work so far still holds.\n'
    patch(id, { state: 'unread', since: 'now', says: 'Took your message into account' })
  })
}
const openPr = id => {
  const s = sess(id), n = 456; s.pr = { n, status: 'Checks running' }; s.canPr = false
  talkOf(s).push({ role: 'tools', text: `Opened pull request #${n} against ${proj(s.project).base}`, took: '' }); patch(id, { says: `Pull request #${n} is open, checks are running` }); render()
  later(4000, () => { if (s.pr.status !== 'Checks running') return; s.pr.status = 'Ready to merge'; if (s.state === 'unread') patch(id, { says: `Pull request #${n} is open and its checks pass` }) })
}
const merge = id => {
  const s = sess(id), before = { ...s, pr: { ...s.pr } }; s.pr.status = 'Merged'; ui.confirm = null
  talkOf(s).push({ role: 'tools', text: `Merged pull request #${before.pr.n}`, took: '' }); patch(id, { state: 'done', says: 'PR merged', since: 'now' }); render(); toast(`Merged #${before.pr.n} into ${proj(s.project).base}`)
}
const finish = id => {
  const s = sess(id), was = { state: s.state, says: s.says }
  patch(id, { state: 'done' }); toast(`${s.title} is done`, () => patch(id, was)); go(homeOf(s.project))
}
const archive = ids => {
  const list = ids.map(sess).filter(Boolean); list.forEach(s => { s.archived = true; ui.sel.delete(s.id) })
  render(); const gb = list.reduce((a, s) => a + (parseFloat(s.disk) || 0), 0)
  toast(`Archived ${plural(list.length, 'session')}${gb ? `, ${gb.toFixed(1)} GB freed` : ''}`, () => list.forEach(s => { s.archived = false }))
}
// nothing is lost by archiving it: no uncommitted changes and not stopped halfway
const safe = (s, over = 7) => s.old && !s.archived && ['idle', 'done'].includes(s.state) && days(s) > over && !['Changes not committed', 'Stopped halfway'].includes(s.says)
const AGENTS = [['Claude Code', 'opus'], ['Claude Code', 'sonnet'], ['Codex', 'gpt']]
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 5).join('-')
const compOf = key => (ui.comp[key] ||= { text: '', mode: 'talk', agent: 0, attach: [], pid: 'atlas-web' })
const begin = (pid, c) => {
  const p = proj(pid), text = c.text.trim(), build = c.mode === 'build', [harness, model] = AGENTS[c.agent], id = 'n' + ui.n++
  const used = c.attach.map(a => p.material.find(m => m.id === a)).filter(Boolean)
  const branch = build ? 'task/' + slug(text) : null
  data.sessions.unshift({ id, project: pid, type: build ? 'task' : 'general', title: text.length > 64 ? text.slice(0, 62).trimEnd() + '…' : text, harness, model, state: 'working', since: 'now', says: build ? `Making ${branch} from ${p.base}` : 'Reading the brief', branch, pr: null, context: 2, tokens: '9k', cost: '', used: used.map(m => m.id) })
  const run = { role: 'tools', text: build ? `Making ${branch} from ${p.base}` : 'Reading the brief', took: '', live: true }
  data.talk[id] = [{ role: 'you', at: 'now', text }, run]
  c.text = ''; c.attach = []
  go('s/' + id)
  later(2000, () => {
    run.live = false; run.text = build ? `Made ${branch} from ${p.base}` : `Read the brief${used.length ? ` and ${used.map(m => m.title).join(', ')}` : ''}`
    data.talk[id].push({ role: 'agent', at: 'now', text: build ? 'The branch is ready and nothing in it has changed yet. I am reading the code this touches before I edit anything.' : 'I have what the project says so far. Before I go further: what should be true when this is finished?' })
    patch(id, build ? { says: 'Reading the code this touches' } : { state: 'question', says: 'What should be true when this is finished?' })
    const s = sess(id); s.extra = `\n• ${data.talk[id].at(-1).text}\n`
  })
}
const draftBrief = p => {
  const id = 'n' + ui.n++, list = of(p.id).slice(0, 3).map(s => s.title), run = { role: 'tools', text: 'Reading the README and past sessions', took: '', live: true }
  data.sessions.unshift({ id, project: p.id, type: 'general', title: 'Draft the brief', harness: 'Claude Code', model: 'opus', state: 'working', since: 'now', says: run.text, branch: null, pr: null, context: 4, tokens: '14k', cost: '' })
  data.talk[id] = [{ role: 'you', at: 'now', text: 'Write a first brief for this project from its README and past sessions.' }, run]
  render(); toast('Drafting the brief. You can keep working here')
  later(2600, () => {
    run.live = false; run.text = 'Read the README and past sessions'
    const wrote = !p.body.trim(); if (wrote) p.body = `${p.goal}, in ${p.repo}. Branches start from ${p.base}.\n\nThe latest work: ${list.join('; ')}.`
    data.talk[id].push({ role: 'agent', at: 'now', text: wrote ? 'There is a first draft in the brief. It only says what the code and the sessions show, so correct whatever is wrong.' : 'You wrote the brief while I was reading, so I left yours alone.' })
    patch(id, { state: 'unread', says: wrote ? 'A first draft is in the brief' : 'Left your own brief as it is' })
  })
}
const createDraft = first => {
  const d = ui.draft, title = d.title.trim() || (first ? first.split(/\s+/).slice(0, 4).join(' ') : '')
  if (!title) { $('[data-k="title"]')?.focus(); toast('Give it a name first. That is all it needs'); return null }
  let id = slug(title) || 'project'; while (data.projects.some(p => p.id === id)) id += '-2'
  const repo = d.start === 'repo' && d.where.trim() ? d.where.trim() : null
  data.projects.push({ ...d, draft: undefined, id, title, hue: hueOf(title), repo, base: repo ? 'main' : undefined, folder: d.start === 'folder' ? d.where.trim() : '', env: false })
  return id
}
const KIND = u => (/notion\.(so|com|site)/.test(u) ? 'notion' : /figma\.com/.test(u) ? 'figma' : 'link')
const isUrl = t => /^https?:\/\/\S+$/i.test(t.trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t.trim())
const addMaterial = (p, m) => {
  const it = { id: 'x' + ui.n++, added: 'now', ...m }; p.material.unshift(it)
  if (it.kind === 'link' || it.kind === 'notion' || it.kind === 'figma') { it.read = 'Reading'; later(1500, () => { it.read = 'Read just now' }) }
  render()
}
const addText = (p, t) => {
  t = t.trim(); if (!t) return
  if (isUrl(t)) { const u = t.replace(/^https?:\/\//, ''), host = u.split('/')[0], tail = decodeURIComponent(u.split('/').filter(Boolean).slice(1).pop() || '').split(/[?#]/)[0].replace(/[-_]/g, ' ').trim(); addMaterial(p, { kind: KIND(t), title: tail ? tail[0].toUpperCase() + tail.slice(1) : host, from: host }) }
  else { const [a, ...b] = t.split('\n'); const long = a.length > 60; addMaterial(p, { kind: 'note', title: long ? 'Note' : a, note: long ? t : b.join('\n').trim(), from: 'You', read: 'Text' }) }
}
const addFiles = (p, files, how) => [...files].forEach(f => {
  if (f.type.startsWith('image/')) { const r = new FileReader(); r.onload = () => addMaterial(p, { kind: 'capture', title: !f.name || f.name === 'image.png' ? 'Pasted image' : f.name, from: how, read: 'Image', src: r.result }); r.readAsDataURL(f) }
  else addMaterial(p, { kind: 'file', title: f.name, from: how, read: /\.(pdf|md|txt|csv|json|html?)$/i.test(f.name) ? 'Text read' : 'Not a format the agent reads' })
})

/* ---------- pieces ---------- */
const area = (k, value, placeholder, cls, oninput, extra = {}) => h('textarea', { k, class: cls, rows: 1, placeholder, 'aria-label': extra.label || placeholder, value, 'data-auto': true, oninput: e => { oninput(e.target.value); fit(e.target) }, ...extra })
const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }
const tile = (p, cls = '') => h('span', { class: `tile hue-${p.hue} ${cls}`, 'aria-hidden': 'true' }, (p.id || p.title || '+')[0].toUpperCase())
const NEEDY = s => needs(s) || s.state === 'unread'
const attention = p => of(p.id).filter(needs).sort(byNeed)[0] || of(p.id).find(s => s.state === 'unread') || of(p.id).find(s => s.state === 'working')
const byNeed = (a, b) => [...NEED, 'unread'].indexOf(a.state) - [...NEED, 'unread'].indexOf(b.state)
const waitingList = () => data.sessions.filter(s => !s.archived && NEEDY(s)).sort(byNeed)
const tightest = () => (ui.pin === null ? [...D.limits].sort((a, b) => b.pct - a.pct)[0] : D.limits[ui.pin])
const tone = pct => (pct >= 90 ? 'var(--err)' : pct >= 80 ? 'var(--wait)' : 'var(--ink-3)')
const meter = pct => h('span', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `width:${pct}%;background:${tone(pct)}` }))
const ring = pct => { const s = document.createElement('span'); s.innerHTML = `<svg class="ring" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7"/><circle class="v" cx="9" cy="9" r="7" stroke="${tone(pct)}" pathLength="100" stroke-dasharray="${pct} 100"/></svg>`; return s.firstChild }
const kb = k => h('kbd', { 'aria-hidden': 'true' }, k)
const theme = () => document.documentElement.dataset.theme
const setTheme = t => { const c = document.documentElement; c.classList.add('swap'); c.dataset.theme = t; setTimeout(() => c.classList.remove('swap'), 60) }
if (!theme()) { const day = matchMedia('(prefers-color-scheme: light)'); setTheme(day.matches ? 'light' : 'dark') }
new MutationObserver(() => { render(); renderOver() }).observe(document.documentElement, { attributeFilter: ['data-theme'] })
const openMenu = () => { ui.side = false; ui.dialog = { type: 'menu' }; render(); renderOver() }
const toggleSide = () => { if (phone.matches) ui.side = !ui.side; else if (folded()) { ui.paneOpen = false; ui.slim = false } else ui.slim = !ui.slim; render() }
const phone = matchMedia('(max-width: 760px)')
// on a small window an open pane and the conversation both need the room, so the sidebar folds to its icons
const folds = matchMedia('(min-width: 900px) and (max-width: 1240px)')
const folded = () => folds.matches && ui.route.v === 'session' && ui.paneOpen
const isSlim = () => !phone.matches && (ui.slim || folded())
folds.addEventListener('change', () => render())

/* ---------- the sidebar: projects, and the open one shows its sessions in place ---------- */
const SHORT = { 'PR merged': 'Merged', 'Changes not committed': 'Not committed', 'Waiting on QA': 'In QA', 'PR open, needs review': 'In review', 'Stopped halfway': 'Stopped' }
const row = (s, on) => {
  const q = group(s) === 'quiet'
  return h('button', { class: `s ${q ? 'q' : ''} ${on ? 'on' : ''}`, 'data-row': true, k: 'row-' + s.id, 'aria-current': on ? 'page' : null, title: `${s.title}. ${s.says}, ${s.since}`, onclick: () => go(sessTo(s.id)) },
    h('span', { class: 't' }, s.title), q ? [h('span', { class: 'r age' }, s.since), h('span', { class: 'r out' }, SHORT[s.says] || s.says)] : h('span', { class: 'r' }, count(s), h('span', { class: 'sr' }, WORD[s.state] + '. '), glyph(s.state)))
}
const sessionsOf = (p, active) => {
  const all = of(p.id), quiet = all.filter(s => group(s) === 'quiet').sort((a, b) => days(a) - days(b)), openAll = ui.openQuiet.has(p.id)
  let shown = openAll ? quiet : quiet.slice(0, 3); const cur = quiet.find(s => s.id === active); if (cur && !shown.includes(cur)) shown = [...shown, cur]
  const old = quiet.filter(s => safe(s)), live = ['need', 'ready', 'work'].flatMap(g => all.filter(s => group(s) === g))
  return h('div', { class: 'kids', role: 'group', 'aria-label': `Sessions in ${p.id || 'the new project'}` },
    !all.length && h('p', { class: 'lead' }, 'Its sessions gather here.'),
    live.map(s => row(s, s.id === active)), shown.map(s => row(s, s.id === active)),
    (quiet.length > 3 || (openAll && old.length > 0)) && h('div', { class: 'more' }, h('button', { k: 'morequiet', 'aria-expanded': String(openAll), onclick: () => { openAll ? ui.openQuiet.delete(p.id) : ui.openQuiet.add(p.id); render() } }, openAll ? 'Show fewer' : `${quiet.length - 3} older`),
      openAll && old.length > 0 && h('button', { k: 'archq', title: 'Nothing uncommitted and quiet for over a week', onclick: () => archive(old.map(s => s.id)) }, `Archive ${old.length} over a week old`)))
}
const side = () => {
  const r = ui.route, active = r.v === 'session' ? r.id : null, here = r.v === 'project' ? r.id : active ? sess(active).project : null, lim = tightest(), slim = isSlim()
  const nav = (k, icon, label, key, on, run) => h('button', { class: `nav ${on ? 'on' : ''}`, k, title: slim ? label : null, 'aria-label': slim ? label : null, 'aria-current': on ? 'page' : null, onclick: run }, ico(icon), h('span', { class: 'n' }, label), key && kb(key))
  const entry = p => {
    const open = p.draft || here === p.id, a = attention(p), on = p.draft || (r.v === 'project' && here === p.id)
    return h('div', { class: `proj ${open ? 'open' : ''}` },
      h('div', { class: 'ph' }, h('button', { class: `p ${on ? 'on' : ''} ${a ? '' : 'dim'}`, 'data-row': true, k: 'p-' + p.id, title: slim ? p.id : null, 'aria-label': a ? `${p.id}, ${WORD[a.state].toLowerCase()}` : p.id || 'New project', 'aria-current': on ? 'page' : null, onclick: () => (p.draft ? $('[data-k="title"]').focus() : go(homeOf(p.id))) }, tile(p), h('span', { class: 'n', 'data-draftname': p.draft ? true : null }, p.draft ? p.title.trim() || 'New project' : p.id), (slim || !open) && a && glyph(a.state)),
        open && !p.draft && !slim && h('button', { class: 'icon s-new', k: 'nav-new', title: 'New session (C)', 'aria-label': `New session in ${p.id}`, onclick: () => go(homeOf(p.id), focusComposer) }, ico('plus'))),
      open && !slim && sessionsOf(p, active))
  }
  return h('nav', { class: 'side', 'aria-label': 'Projects' },
    h('div', { class: 'sh' }, h('button', { class: 'mark', k: 'mark', 'aria-label': 'Orky, home', onclick: () => go('start') }, h('span', { svg: MARK }), h('span', { class: 'n' }, 'Orky')),
      h('button', { class: 'icon', k: 'find', title: 'Search everything (/)', 'aria-label': 'Search everything', onclick: () => openPalette() }, ico('search'), kb('/')),
      h('button', { class: 'icon', k: 'slim', title: slim ? 'Show the sidebar ([)' : 'Hide the sidebar ([)', 'aria-label': slim ? 'Show the sidebar' : 'Hide the sidebar', 'aria-expanded': String(!slim), onclick: toggleSide }, ico('menu'), kb('['))),
    h('div', { class: 'scroll', 'data-scroll': 'side' },
      nav('all', 'home', 'Home', '0', r.v === 'start', () => go('start')), nav('every', 'all', 'All sessions', null, r.v === 'sessions', () => go('sessions')),
      h('div', { class: 'grp' }, h('h2', {}, 'Projects'), h('button', { class: 'icon', k: 'new', title: 'New project (N)', 'aria-label': 'New project', onclick: () => go('new-project') }, ico('plus'), kb('N'))),
      ui.draft && entry(ui.draft), data.projects.map(entry),
      r.v === 'page' && [h('div', { class: 'grp' }, h('h2', {}, 'Pages')), D.pages.map(n => navRow(n, n === r.id)), h('div', { class: 'grp' }, h('h2', {}, 'Modules')), D.modules.map(n => navRow(n, n === r.id))]),
    h('div', { class: 'foot' },
      h('button', { class: 'nav limit', k: 'foot', title: `${lim.harness}, ${lim.account}: ${lim.pct}% of its ${lim.window} limit used`, 'aria-label': `Limits. ${lim.harness} for ${lim.account} has used ${lim.pct}% of its ${lim.window} limit`, onclick: openMenu }, ring(lim.pct), h('span', { class: 'n' }, `${lim.pct}% of ${lim.window} limit`)),
      h('button', { class: 'icon', k: 'pages', title: 'Pages and modules (P)', 'aria-label': 'Pages and modules', onclick: openMenu }, ico('pages'), kb('P')),
      h('button', { class: 'icon', k: 'theme', title: theme() === 'dark' ? 'Change to day' : 'Change to night', 'aria-label': theme() === 'dark' ? 'Change to day' : 'Change to night', onclick: () => setTheme(theme() === 'dark' ? 'light' : 'dark') }, ico(theme() === 'dark' ? 'sun' : 'moon'))))
}

/* ---------- the dock: every live session, always in the same place ---------- */
const dock = () => {
  for (const s of data.sessions) if (!s.archived && group(s) !== 'quiet' && !ui.dock.includes(s.id)) ui.dock.push(s.id)
  const here = ui.route.v === 'session' ? ui.route.id : null
  ui.dock = ui.dock.filter(id => { const s = sess(id); return s && !s.archived && (group(s) !== 'quiet' || id === here) })
  const more = waitingList().some(s => s.id !== here)
  if (!ui.dock.length) return h('div', { class: 'dockbar' })
  // Back sits outside the dock, so the sessions never move; names are printed on the desk beside it, so they never cover a page
  return h('div', { class: 'dockbar' }, h('div', { class: 'dockl' }, ui.back && h('button', { class: 'dk word back', k: 'dk-back', 'aria-label': `Back to ${ui.back.name}`, 'data-name': ui.back.name, 'data-sub': 'As you left it', onclick: goBack }, ico('ret'), h('span', { class: 'lab' }, 'Back'), kb('esc'))),
    h('nav', { class: 'dock', 'aria-label': 'Live sessions' },
    data.projects.map(p => [p, ui.dock.map(sess).filter(s => s.project === p.id)]).filter(([, l]) => l.length).map(([p, l]) => h('span', { class: `dg ${l.length > 1 ? 'many' : ''}` }, l.map((s, i) => h('button', { class: `dk ${s.id === here ? 'on' : ''} ${NEEDY(s) ? 'needy' : ''}`, k: 'dk-' + s.id, 'aria-current': s.id === here ? 'page' : null, 'aria-label': `${s.title}, ${s.project}, ${WORD[s.state].toLowerCase()}${freshOf(s).length ? ', ' + plural(freshOf(s).length, 'new update') : ''}`, 'data-name': s.title, 'data-sub': `${s.project}, ${freshOf(s).length ? plural(freshOf(s).length, 'new update') : WORD[s.state].toLowerCase()}`, onclick: () => s.id !== here && jump(s.id) }, i === 0 && [h('span', { class: 'let', 'aria-hidden': 'true' }, p.id[0].toUpperCase()), h('span', { class: 'nm', 'aria-hidden': 'true' }, p.id)], glyph(s.state), freshOf(s).length > 0 && h('i', { class: 'dotn', 'aria-hidden': 'true' }))))),
    more && h('span', { class: 'sep' }),
    more && h('button', { class: 'dk word', k: 'dk-next', 'aria-label': 'Go to the next one that waits', 'data-name': 'Next one that waits', 'data-sub': 'Space, and Esc to come back', onclick: jumpNext }, h('span', { class: 'lab' }, 'Next'), ico('open'), kb('space'))),
    h('p', { class: 'dockname', 'aria-hidden': 'true' }))
}
const who = e => { const w = $('.dockname'); if (!w) return; const t = e.target.closest?.('.dockbar [data-name]'); if (!t && !w.childNodes.length) return; w.replaceChildren(...(t ? [h('b', {}, t.dataset.name), t.dataset.sub] : [])) }
addEventListener('mouseover', who); addEventListener('focusin', e => e.target.matches?.(':focus-visible') && who(e))
const nameHere = () => { const r = ui.route; return r.v === 'start' ? 'Home' : r.v === 'project' ? proj(r.id).title : r.v === 'session' ? sess(r.id).title : r.v === 'sessions' ? 'All sessions' : r.v === 'new' ? 'New project' : r.id }
// a jump remembers the page, its scroll and the field you were in; drafts live in the state and never leave
const jump = id => {
  if (!ui.back && ui.route.v !== 'new') { const a = document.activeElement; ui.back = { raw: current || '#start', name: nameHere(), pane: ui.pane, paneOpen: ui.paneOpen, full: ui.full, front: ui.front, pos: [...document.querySelectorAll('#app .stage [data-scroll]')].map(e => [e.dataset.scroll, e.scrollTop]), k: lastField && lastField.route === current ? lastField.k : null, sel: lastField && lastField.route === current ? lastField.sel : null } }
  if (ui.back && ui.back.raw === '#' + sessTo(id)) return goBack()
  go(sessTo(id), null, { jump: true, move: ui.route.v === 'start' })
}
const jumpNext = () => {
  const l = waitingList(), here = ui.route.v === 'session' ? ui.route.id : null, i = l.findIndex(s => s.id === here), n = l[(i + 1) % (l.length || 1)]
  n && n.id !== here ? jump(n.id) : toast('Nothing else waits on you')
}
const goBack = () => {
  const b = ui.back; if (!b) return
  ui.back = null; go(b.raw.slice(1)); Object.assign(ui, { pane: b.pane, paneOpen: b.paneOpen, full: b.full, front: b.front }); render()
  for (const [k, y] of b.pos) { const e = $(`#app [data-scroll="${CSS.escape(k)}"]`); if (e) e.scrollTop = y }
  const f = b.k && $(`#app [data-k="${CSS.escape(b.k)}"]`); if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(...b.sel) } catch { /* not a text field */ } }
}
let lastField = null
addEventListener('focusout', e => { const t = e.target; if (!drawing && typing(t) && t.dataset.k && t.value) lastField = { k: t.dataset.k, route: current, sel: [t.selectionStart, t.selectionEnd] } }, true)

/* ---------- the bar on top of a sheet: clear at rest, glass once something passes under it ---------- */
const bar = (title, ...right) => h('header', { class: 'bar' }, h('button', { class: 'icon only-s', k: 'openside', 'aria-label': 'Show projects', onclick: toggleSide }, ico('menu')), h('div', { class: 'bt' }, title), h('div', { class: 'br' }, right))
const small = t => h('span', { class: 'small', 'aria-hidden': 'true' }, t)

const agentPick = (c, k) => h('select', { class: 'pick', k: k + '-agent', 'aria-label': 'Agent and model', onchange: e => { c.agent = +e.target.value } }, AGENTS.map((a, i) => { const o = h('option', { value: String(i) }, `${a[0]}, ${a[1]}`); o.selected = i === c.agent; return o }))
const mic = (k, c) => h('button', { class: `icon mic ${ui.listen === k ? 'on' : ''}`, k: 'mic-' + k, title: 'Speak instead of typing', 'aria-label': ui.listen === k ? 'Listening' : 'Speak instead of typing', 'aria-pressed': String(ui.listen === k), onclick: () => { if (ui.listen) { ui.listen = null; return render() } ui.listen = k; render(); later(1900, () => { if (ui.listen !== k) return; ui.listen = null; c.text = `${c.text ? c.text + ' ' : ''}Check it on the small screens too` }) } }, ico('mic'))
const sendButton = (k, label, c, send) => h('button', { class: `send ${c.text.trim() ? 'ready' : ''}`, k, title: `${label} (↵)`, 'aria-label': label, onclick: send }, ico('up'))
const wake = v => { const b = $('.comp:focus-within .send'); if (b) b.classList.toggle('ready', !!v.trim()) }
const composer = (key, opts = {}) => {
  const c = compOf(key), pid = opts.choose ? c.pid : opts.pid, p = proj(pid), draft = p.draft, noRepo = !p.repo && !(draft && p.start === 'repo' && p.where.trim())
  const send = () => {
    if (!c.text.trim()) { $(`[data-k="comp-${key}"]`)?.focus(); return }
    let id = pid
    if (draft) { id = createDraft(c.text.trim()); if (!id) return }
    if (c.mode === 'build' && !proj(id).repo) { const moved = compOf(id); if (moved !== c) { Object.assign(moved, c); delete ui.comp[key] } if (ui.route.id !== id) go(homeOf(id)); openLink(id, true); renderOver(); return }
    begin(id, c)
  }
  const mode = (m, l) => h('button', { role: 'radio', k: `${key}-${m}`, 'aria-checked': String(c.mode === m), onclick: () => { c.mode = m; ui.open = key; render() } }, l)
  const hint = c.mode === 'talk' ? 'A conversation, no branch' : noRepo ? ['Needs a repository.', !draft && h('button', { class: 'txt', k: key + '-link', onclick: () => { openLink(pid); renderOver() } }, 'Link one')] : `On a new branch from ${p.base || 'main'}`
  const open = ui.open === key || c.text || c.attach.length || c.mode === 'build'
  return h('div', { class: `float ${opts.cls || ''}` }, h('div', { class: `comp ${open ? 'open' : ''}`, 'data-comp': key },
    c.attach.length > 0 && h('div', { class: 'chips' }, c.attach.map(id => { const m = p.material.find(x => x.id === id); return m && h('span', { class: 'chip' }, m.title, h('button', { 'aria-label': `Leave out ${m.title}`, onclick: () => { c.attach = c.attach.filter(x => x !== id); render() } }, ico('x'))) })),
    h('div', { class: 'line' }, area('comp-' + key, c.text, opts.ph || `Start something in ${p.id || 'this project'}`, '', v => { c.text = v; wake(v) }, { onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }, label: 'What to start' }),
      opts.choose && h('select', { class: 'pick bare', k: 'choose', 'aria-label': 'Project', onchange: e => { c.pid = e.target.value; ui.open = key; render() } }, data.projects.map(x => { const o = h('option', { value: x.id }, x.id); o.selected = x.id === pid; return o })), mic(key, c), sendButton(key + '-go', draft ? 'Create and start' : 'Start', c, send)),
    h('div', { class: 'more' }, h('div', { class: 'in' }, h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Talk or build' }, mode('talk', 'Talk'), mode('build', 'Build')), agentPick(c, key), h('span', { class: 'hint' }, hint)))))
}
let drawing = false
addEventListener('focusin', e => { const c = e.target.closest?.('.comp[data-comp]'); if (c) { ui.open = c.dataset.comp; c.classList.add('open') } })
addEventListener('focusout', e => { if (drawing) return; const c = e.target.closest?.('.comp[data-comp]'); if (!c || c.contains(e.relatedTarget)) return; const s = ui.comp[c.dataset.comp]; ui.open = null; if (!s || !(s.text || s.attach.length || s.mode === 'build')) c.classList.remove('open') })

/* ---------- home: what waits is a stack, and the front one can be answered ---------- */
const optionButtons = (s, small) => {
  const m = talkOf(s).find(x => x.role === 'ask' || x.role === 'question'); if (!m) return []
  if (m.role === 'ask') return m.options.map((o, i) => h('button', { class: `btn ${i === 0 ? 'main' : ''}`, 'data-n': i + 1, k: `${s.id}-o${i}`, onclick: () => settle(() => answerPermission(s.id, o)) }, o, kb(String(i + 1))))
  return m.options.map((o, i) => h('button', { class: 'btn', 'data-n': i + 1, k: `${s.id}-o${i}`, title: small ? o.detail : null, onclick: () => settle(() => answerQuestion(s.id, i)) }, small ? o.label : h('span', {}, o.label, h('small', {}, o.detail)), kb(String(i + 1))))
}
// on home an answered card settles into the rows under it, and the next one comes forward
const settle = fn => { if (ui.route.v !== 'start') return fn(); glide(() => { ui.front = null; fn(); if (document.activeElement === document.body || !$('#app').contains(document.activeElement)) $('.card .big')?.focus({ preventScroll: true }) }) }
const readyButtons = s => {
  if (s.canPr) return [h('button', { class: 'btn main', 'data-n': 1, k: s.id + '-pr', onclick: () => openPr(s.id) }, 'Open pull request', kb('1'))]
  if (s.pr?.status === 'Ready to merge') return ui.confirm === s.id
    ? [h('button', { class: 'btn main', 'data-n': 1, k: s.id + '-m', onclick: () => settle(() => merge(s.id)) }, `Merge into ${proj(s.project).base}`, kb('1')), h('button', { class: 'btn bare', k: s.id + '-n', onclick: () => { ui.confirm = null; render() } }, 'Not yet')]
    : [h('button', { class: 'btn main', 'data-n': 1, k: s.id + '-m', onclick: () => { ui.confirm = s.id; render() } }, `Merge #${s.pr.n}`, kb('1'))]
  return []
}
const VERB = { permission: 'asks permission', question: 'asks a question', error: 'stopped on an error', unread: 'is ready for you', working: 'is working' }
const askOf = s => talkOf(s).find(x => x.role === 'ask')
const bigText = s => (s.state === 'permission' && askOf(s) ? `${askOf(s).why}?` : s.says)
const named = s => `view-transition-name:it-${s.id}`
const card = s => {
  const ask = s.state === 'permission' && askOf(s), own = ui.own === s.id, asks = s.state === 'question' || s.state === 'error', acts = needs(s) ? optionButtons(s, true) : readyButtons(s)
  const answer = () => { const t = (ui.ownText || '').trim(); if (!t) return $('[data-k="own"]')?.focus(); ui.own = null; ui.ownText = ''; settle(() => say(s.id, t)) }
  const stop = () => { ui.own = null; render(); $('[data-k="ownopen"]')?.focus() }
  return h('article', { class: 'card', style: named(s) }, h('div', { class: 'ct' }, glyph(s.state), h('p', {}, h('button', { class: 'pj', k: 'cp-' + s.id, onclick: () => go(homeOf(s.project)) }, s.project), ' ', h('span', { class: `st-${s.state}` }, VERB[s.state])), h('span', { class: 'age' }, s.since)),
    h('button', { class: 'big', 'data-row': true, k: 'say-' + s.id, title: 'Open the session', onclick: () => go(sessTo(s.id), null, { move: true }) }, bigText(s)),
    ask ? h('pre', { class: 'well' }, ask.command) : h('p', { class: 'ctx' }, s.title),
    own ? h('div', { class: 'acts' }, h('input', { class: 'field', k: 'own', value: ui.ownText || '', placeholder: 'Answer in your own words', 'aria-label': `Answer ${s.title}`, oninput: e => { ui.ownText = e.target.value }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); answer() } if (e.key === 'Escape') { e.stopPropagation(); stop() } } }), h('button', { class: 'btn main', k: 'ownsend', onclick: answer }, 'Send'), h('button', { class: 'btn bare', k: 'ownno', onclick: stop }, 'Cancel'))
      : h('div', { class: 'acts' }, acts, asks && h('button', { class: 'btn bare', k: 'ownopen', onclick: () => { ui.own = s.id; ui.ownText = ''; render(); $('[data-k="own"]')?.focus() } }, 'Write an answer'),
        freshOf(s).length > 0 && h('button', { class: 'btn', k: 'upd', onclick: () => openNews(s) }, `Read ${plural(freshOf(s).length, 'update')}`),
        s.state === 'unread' && h('button', { class: `btn ${acts.length ? 'bare' : ''}`, k: 'read', onclick: () => settle(() => { patch(s.id, { state: 'idle' }); render() }) }, 'Mark as read')))
}
const start = () => {
  const l = waitingList(), front = l.find(s => s.id === ui.front) || l[0], stack = front ? [front, ...l.filter(s => s !== front)] : [], work = data.sessions.filter(s => !s.archived && s.state === 'working')
  const quiet = data.projects.filter(p => !of(p.id).some(s => group(s) !== 'quiet')), news = data.sessions.filter(s => !s.archived).flatMap(s => freshOf(s).map(u => [s, u])).sort((a, b) => (parseInt(a[1].at) || 0) - (parseInt(b[1].at) || 0))
  const head = !l.length ? 'Nothing waits on you' : l.some(needs) ? 'Waiting on you' : 'Ready for you'
  return h('main', { class: 'view start' }, h('section', { class: 'sheet centre' }, bar(small(head)),
    h('div', { class: 'scroll', 'data-scroll': 'start' }, h('div', { class: 'col' }, h('h1', {}, head),
      stack.length > 0 && h('div', { class: 'stack' }, card(front), stack.slice(1).map((s, i) => h('button', { class: `peek d${Math.min(i + 1, 3)}`, 'data-row': true, k: 'peek-' + s.id, style: named(s), 'aria-label': `${s.project} ${VERB[s.state]}. ${bigText(s)} Bring it to the front`, onclick: () => glide(() => { ui.front = s.id; ui.own = null; ui.confirm = null; render(); $(`[data-k="say-${s.id}"]`)?.focus({ preventScroll: true }) }) }, glyph(s.state), h('span', { class: 'pj' }, s.project), h('span', { class: 't' }, bigText(s)), h('span', { class: 'age' }, s.since)))),
      news.length > 0 && h('section', { class: 'work' }, h('h2', {}, 'New on your tickets'), news.slice(0, 4).map(([s, u]) => h('button', { class: 'w', 'data-row': true, k: 'nw-' + u.id, title: s.title, onclick: () => openNews(s) }, srcMark(u.src), h('span', { class: 'pj' }, s.project), h('span', { class: 't' }, `${u.who} ${didWhat(u)} in ${u.where}`), h('span', { class: 'age' }, u.at)))),
      work.length > 0 && h('section', { class: 'work' }, h('h2', {}, 'Working'), work.map(s => h('button', { class: 'w', 'data-row': true, k: 'w-' + s.id, style: named(s), title: s.title, onclick: () => go(sessTo(s.id)) }, glyph('working'), h('span', { class: 'pj' }, s.project), h('span', { class: 't' }, s.says), h('span', { class: 'age' }, s.since)))),
      quiet.length > 0 && h('p', { class: 'quiet' }, quiet.map((p, i) => [i === 0 ? '' : i === quiet.length - 1 ? ' and ' : ', ', h('button', { k: 'q-' + p.id, onclick: () => go(homeOf(p.id)) }, p.id)]), quiet.length === 1 ? ' is quiet.' : ' are quiet.'))),
    composer('start', { choose: true, ph: 'Start something new' })))
}
const TYPE = { task: 'Dev', review: 'Review', loop: 'Loop', general: 'Talk' }
const focusComposer = () => { $('.home .comp textarea')?.focus() }

/* ---------- project: a document, and the things it is made from ---------- */
const readable = m => {
  const t = m.read || ''
  if (t === 'Reading') return ['go', 'spin', 'Reading']
  if (/^Changed/.test(t)) return ['changed', null, t]
  if (/^(Needs|Not )/.test(t)) return ['no', null, t]
  return ['ok', null, t === 'Image' ? 'Agent sees the image' : t === 'Text' ? 'Agent reads the text' : t]
}
const readLine = (p, m) => {
  const [cls, i, t] = readable(m)
  return h('span', { class: `read ${cls}` }, i && ico(i, 'spin'), t, cls === 'changed' && h('button', { class: 'txt', k: 'again-' + m.id, onclick: () => { m.read = 'Reading'; render(); later(1400, () => { m.read = 'Read just now' }) } }, 'Read again'), cls === 'no' && m.kind === 'link' && ui.paste !== m.id && h('button', { class: 'txt', k: 'paste-' + m.id, onclick: () => { ui.paste = m.id; render(); $('[data-k="pastebox"]')?.focus() } }, 'Paste its text'))
}
const matTools = (p, m) => {
  const c = compOf(p.draft ? 'draft' : p.id), on = c.attach.includes(m.id)
  return h('span', { class: 'tools' }, !p.draft && h('button', { class: 'icon', k: 'use-' + m.id, 'aria-pressed': String(on), title: on ? 'Leave out of the next message' : 'Use in the next message', 'aria-label': `Use ${m.title} in the next message`, onclick: () => { c.attach = on ? c.attach.filter(x => x !== m.id) : [...c.attach, m.id]; render() } }, ico('clip')),
    h('button', { class: 'icon', k: 'rm-' + m.id, title: 'Remove', 'aria-label': `Remove ${m.title}`, onclick: () => { const at = p.material.indexOf(m); p.material.splice(at, 1); c.attach = c.attach.filter(x => x !== m.id); render(); toast(`Removed ${m.title}`, () => p.material.splice(at, 0, m)) } }, ico('x')))
}
const shot = m => (m.src ? h('img', { src: m.src, alt: m.title }) : h('span', { class: 'pic', svg: SHOTS[m.id] || SHOTS.m4 }))
const bars = (...w) => h('span', { class: 'bars' }, w.map(x => h('i', { style: `width:${x}%` })))
// each kind of material keeps the shape it has outside: a photo, a phone screen, frames, a page, a note
const thing = m => {
  if (m.src) return h('span', { class: 'ob photo' }, h('img', { src: m.src, alt: '' }))
  if (m.id === 'm3') return h('span', { class: 'ob screen', svg: FREE.m3 })
  if (m.id === 'm4') return h('span', { class: 'ob frames', svg: FREE.m4 })
  if (SHOTS[m.id]) return h('span', { class: 'ob photo', svg: SHOTS[m.id] })
  if (m.kind === 'note') return h('span', { class: 'ob note' }, m.note || m.title)
  if (m.kind === 'file') return h('span', { class: 'ob sheets' }, h('span', { class: 'pg1' }, h('b', {}, m.title.replace(/\.\w+$/, '').replace(/[-_]/g, ' ')), bars(100, 92, 97, 60)))
  if (m.kind === 'link') { const no = readable(m)[0] === 'no'; return h('span', { class: `ob web ${no ? 'shut' : ''}` }, h('span', { class: 'url' }, m.from), no ? h('span', { class: 'shutter' }, ico('lock')) : h('span', { class: 'bd' }, h('b', {}, m.title), bars(100, 86))) }
  return h('span', { class: 'ob page' }, h('b', {}, m.title), bars(100, 94, 98, 70, 100, 88))
}
const look = (m, el) => { const o = el.querySelector('.ob'); if (o) o.style.viewTransitionName = 'obj'; glide(() => { if (o) o.style.viewTransitionName = ''; ui.dialog = { type: 'look', m }; renderOver() }) }
const material = p => {
  const v = ui.add[p.id] || '', label = h('span', { class: 'read' })
  const paint = t => { label.textContent = !t.trim() ? 'Or drop or paste an image' : isUrl(t) ? 'Press Enter to add the link' : 'Press Enter to add the note' }
  paint(v)
  const pick = h('input', { type: 'file', multiple: true, class: 'sr', tabindex: '-1', 'aria-hidden': 'true', onchange: e => addFiles(p, e.target.files, 'Chosen') })
  const submit = t => { ui.add[p.id] = ''; addText(p, t); $('[data-k="add"]')?.focus() }
  return h('section', { class: 'mat' }, h('h2', {}, 'Material'),
    h('div', { class: 'things' },
      h('div', { class: 'thing blank' }, h('div', { class: 'rest' }, h('div', { class: 'ob note new', onclick: () => $('[data-k="add"]').focus() }, area('add', v, 'Write a note or paste a link', '', t => { ui.add[p.id] = t; paint(t) }, { label: 'Add material', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(e.target.value) } } }))),
        h('div', { class: 'cap' }, h('button', { class: 'txt', k: 'choosefile', onclick: () => pick.click() }, 'Choose a file'), label), pick),
      p.material.map(m => h('figure', { class: 'thing' }, h('button', { class: 'rest', k: 'shot-' + m.id, 'aria-label': `Look at ${m.title}`, onclick: e => look(m, e.currentTarget) }, thing(m)),
        h('figcaption', { class: 'cap' }, h('span', { class: 'ti' }, m.title), readLine(p, m)), matTools(p, m),
        ui.paste === m.id && h('div', { class: 'pastebox' }, area('pastebox', '', 'Paste the text, then press Enter', '', () => {}, { onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); ui.paste = null; render() } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (e.target.value.trim()) { m.read = 'Text you pasted'; m.note = e.target.value.trim().slice(0, 400) } ui.paste = null; render() } } }))))))
}
const about = p => {
  if (p.draft) {
    const opt = (v, l) => h('button', { role: 'radio', k: 'from-' + v, 'aria-checked': String(p.start === v), onclick: () => { p.start = v; p.where = ''; render(); if (v !== 'idea') $('[data-k="where"]')?.focus() } }, l)
    return h('div', { class: 'about from' }, h('span', {}, 'Starts from'), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'What it starts from' }, opt('idea', 'An idea'), opt('folder', 'A folder'), opt('repo', 'A repository')),
      p.start !== 'idea' && h('input', { class: 'field mono', k: 'where', value: p.where, placeholder: p.start === 'repo' ? 'owner/name' : '~/folder', 'aria-label': p.start === 'repo' ? 'Repository' : 'Folder', oninput: e => { p.where = e.target.value } }),
      h('button', { class: 'btn main', k: 'create', onclick: () => { const id = createDraft(); if (id) go('p/' + id, focusComposer) } }, 'Create'))
  }
  if (!p.repo) return h('div', { class: 'about' }, h('span', {}, p.folder ? `Works in ${p.folder}, no repository` : 'No repository'), h('button', { class: 'txt', k: 'linkrepo', onclick: () => { openLink(p.id); renderOver() } }, 'Link a repository'))
  const prs = of(p.id).filter(s => s.pr && s.pr.status !== 'Merged')
  return h('div', { class: `about ${ui.fresh === p.id ? 'fresh' : ''}` }, h('span', { title: 'New branches start here' }, ico('branch'), h('span', { class: 'mono' }, `${p.repo.split('/')[1]}/${p.base}`)),
    prs.map(s => h('button', { class: 'lk', k: 'pr-' + s.id, onclick: () => go(sessTo(s.id)) }, ico('pr'), `#${s.pr.n} ${s.pr.status.toLowerCase()}`)),
    h('label', {}, h('input', { type: 'checkbox', class: 'sw', k: 'env-' + p.id, checked: !!p.env, onchange: e => { p.env = e.target.checked; render() } }), 'A database per session'))
}
const decisions = p => h('section', { class: 'dec' }, h('h2', {}, 'Decisions'),
  h('ul', {}, p.decisions.map(d => { const s = d.from && data.sessions.find(x => x.title === d.from && x.project === p.id); return h('li', {}, h('p', {}, d.text), h('span', { class: 'src' }, `${d.at === 'now' ? 'Just now' : d.at + ' ago'}${d.from ? ', ' : ''}`, s ? h('button', { onclick: () => go(sessTo(s.id)) }, d.from) : d.from)) })),
  area('decide', ui.add['d' + p.id] || '', p.decisions.length ? 'Write a decision' : 'Write one, or keep one from a conversation', 'edit add', v => { ui.add['d' + p.id] = v }, { label: 'Add a decision', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); const t = e.target.value.trim(); if (t) { p.decisions.unshift({ text: t, at: 'now', from: '' }); ui.add['d' + p.id] = ''; render() } } } }))
// the project says what it waits on before anything else, and the answer is one press away
const asking = p => { const l = waitingList().filter(s => s.project === p.id && needs(s)); return l.length > 0 && h('div', { class: 'asks' }, l.map(s => h('div', { class: 'askrow' }, glyph(s.state), h('div', {}, h('b', {}, bigText(s)), h('small', {}, `${s.title}, ${s.since}`)), h('button', { class: 'btn main', k: 'ask-' + s.id, 'aria-label': `${s.state === 'permission' ? 'Review' : 'Answer'}: ${bigText(s)}`, onclick: () => go(sessTo(s.id)) }, s.state === 'permission' ? 'Review' : 'Answer')))) }
const homeView = p => {
  const enter = e => { if (e.key === 'Enter') { e.preventDefault(); if (p.draft) { const id = createDraft(); if (id) go('p/' + id, focusComposer) } else e.target.blur() } }
  return h('main', { class: 'view home' }, h('section', { class: 'sheet centre' }, bar(small(p.title || 'New project'), !p.draft && h('button', { class: 'icon', k: 'setup', title: 'How this project runs', 'aria-label': 'How this project runs', onclick: () => { ui.dialog = { type: 'setup', p }; renderOver() } }, ico('gear'))),
    h('div', { class: 'scroll', 'data-scroll': 'doc' }, h('article', { class: 'doc' },
      area('title', p.title, 'Name this project', 'title edit', v => { p.title = v; if (p.draft) { p.hue = v.trim() ? hueOf(v.trim()) : 0; const n = $('[data-draftname]'); n.textContent = v.trim() || 'New project'; n.previousSibling.replaceWith(tile(p)) } }, { onkeydown: enter, label: 'Project name' }),
      area('goal', p.goal, 'One line on what it is for', 'goal edit', v => { p.goal = v }, { onkeydown: enter, label: 'Goal' }),
      about(p),
      h('div', { class: 'pagebody' }, h('section', {}, !p.draft && asking(p), area('body', p.body, 'Write what this is about. Every session reads this page first', 'body edit', v => { p.body = v }, { label: 'Brief' }), !p.draft && !p.body && p.repo && of(p.id).length > 0 && h('button', { class: 'btn first', k: 'draftbrief', onclick: () => draftBrief(p) }, 'Draft it from the README and past sessions'), (p.out || p.body) && area('out', p.out, 'What it leaves out, for now', 'out edit', v => { p.out = v }, { label: 'Left out' })), decisions(p)),
      material(p))),
    composer(p.draft ? 'draft' : p.id, { pid: p.id, ph: p.draft ? 'Or say what this is, and start from that' : `Start something in ${p.id}` })))
}

/* ---------- session ---------- */
const message = (s, m, last) => {
  const p = proj(s.project)
  if (m.role === 'you') return h('div', { class: 'm-you' }, m.text)
  if (m.role === 'agent') { const text = m.keep || m.text.split(/(?<=\.)\s/)[0].replace(/\.$/, ''), kept = p.decisions.some(d => d.text === text)
    return h('div', { class: `m-agent ${m.keep ? 'last' : ''}` }, h('p', {}, m.text), h('div', { class: 'under' }, m.at && h('span', {}, m.at === 'now' ? 'Just now' : m.at), kept ? h('span', { class: 'kept' }, 'Kept as a decision') : m.at && h('button', { onclick: () => { p.decisions.unshift({ text, at: 'now', from: s.title }); render(); toast('Kept as a decision in the brief', () => { p.decisions = p.decisions.filter(d => d.text !== text) }) } }, 'Keep as a decision'))) }
  if (m.role === 'tools') { const edited = /^Edited/.test(m.text) && s.id === 's1'; return h('div', { class: 'm-tools' }, m.live && ico('spin', 'spin'), edited ? h('button', { onclick: () => showPane('changes') }, m.text) : m.text, m.took && h('span', { class: 'took' }, m.took)) }
  if (m.role === 'did') return h('div', { class: 'm-tools did' }, ico(m.no ? 'x' : 'check'), m.text, m.code && h('span', { class: 'mono' }, m.code), m.answer && h('b', {}, m.answer))
  if (m.role === 'ask') return h('section', { class: 'ask', style: named(s), 'aria-label': 'Permission' }, h('div', { class: 'hd' }, glyph('permission'), h('span', { class: 'sr' }, 'Asks permission. '), `${m.why}?`), h('pre', { class: 'well' }, m.command), h('div', { class: 'acts' }, optionButtons(s)))
  if (m.role === 'question') return h('section', { class: 'ask', style: named(s), 'aria-label': 'Question' }, h('div', { class: 'hd' }, glyph('question'), h('span', { class: 'sr' }, 'Asks a question. '), m.text), h('div', { class: 'choices' }, optionButtons(s)))
}
const termText = s => {
  if (s.id === 's5') return D.terminal.trimEnd() + '\n' + (s.extra || '')
  if (s.harness === 'Codex') return `codex · ${s.model === 'opus' ? 'gpt' : s.model} · ~/${s.project}\n\n> ${s.title}\n\n• ${s.says}\n${s.extra || ''}`
  const out = [`claude · ${s.model} · ~/${s.project}${s.branch ? '/.tasks/' + s.branch.split('/')[1] : ''}`, '']
  for (const m of talkOf(s)) {
    if (m.role === 'you') out.push(`> ${m.text}`, '')
    if (m.role === 'agent' || m.role === 'tools') out.push(`• ${m.text}`, '')
    if (m.role === 'did') out.push(`• ${m.text} ${m.code || m.answer}`, '')
    if (m.role === 'ask') out.push('! Bash command', `    ${m.command}`, `    ${m.why}`, '', '  Do you want to proceed?', '  ❯ 1. Yes', '    2. Yes, for this session', '    3. No')
    if (m.role === 'question') out.push(`! ${m.text}`, ...m.options.map((o, i) => `  ${i ? ' ' : '❯'} ${i + 1}. ${o.label}`))
  }
  return out.join('\n')
}
const termBox = s => {
  const pre = h('pre', { class: 'term scroll', 'data-scroll': 'term-' + s.id, 'data-end': true, tabindex: '0', 'aria-label': 'Terminal' })
  termText(s).split('\n').forEach((l, i) => { const cls = i === 0 ? 'c' : l.startsWith('>') ? 'y' : l.startsWith('!') ? 'w' : null
    if (l.startsWith('•')) pre.append(h('span', { class: 'b' }, '•'), l.slice(1) + '\n'); else pre.append(cls ? h('span', { class: cls }, l.replace(/^! /, '')) : l, '\n') })
  return h('div', { class: 'termbox' }, pre, h('div', { class: 'tline' }, h('span', { class: 'b', 'aria-hidden': 'true' }, '>'), h('input', { k: 'term', value: ui.term[s.id] || '', placeholder: `Type to ${s.harness}`, 'aria-label': `Type to ${s.harness}`, oninput: e => { ui.term[s.id] = e.target.value }, onkeydown: e => { if (e.key !== 'Enter') return; const v = e.target.value.trim(); if (!v) return; ui.term[s.id] = ''
    const m = talkOf(s).find(x => x.role === 'ask' || x.role === 'question'), n = +v
    if (m && n >= 1 && n <= 3) m.role === 'ask' ? answerPermission(s.id, m.options[n - 1]) : answerQuestion(s.id, n - 1); else say(s.id, v) } }), s.harness === 'Codex' && kb('T')))
}

/* ---------- what a session carries: news from its sources, its subagents, its tools, its memory ---------- */
const T = window.ORKY_TODAY
const NAME = { linear: 'Linear', notion: 'Notion', github: 'GitHub' }
const srcMark = src => h('span', { class: 'src', svg: T.marks[src] })
const itemsOf = s => (data.updates[s.id] ||= [])
const freshOf = s => itemsOf(s).filter(u => !u.seen)
const sourcesOf = s => data.sources[s.id] || []
const brokenOf = s => sourcesOf(s).find(x => x.broken)
const count = s => { const n = freshOf(s).length; return n > 0 && h('span', { class: 'cnt' }, h('span', { class: 'sr' }, plural(n, 'new update')), h('span', { 'aria-hidden': 'true' }, String(n))) }
const didWhat = u => (u.kind === 'edit' ? u.text : u.code ? 'commented on the code' : 'commented')
const markSeen = l => { ui.pane = 'news'; l.forEach(u => { u.seen = true }); render() }
// the comment lands in the reply box, so nothing reaches the agent until you send it
const toAgent = (s, u) => {
  const quote = u.diff ? u.diff.filter(d => d[0] !== ' ').map(d => d.join(' ')).join('\n') : u.text
  const text = `${u.who} ${didWhat(u)} in ${u.where}${u.code ? `, ${u.code.file} line ${u.code.at}` : ''}:\n${quote}\n`
  u.seen = true; ui.pane = 'news'
  if (s.harness === 'Codex') ui.term[s.id] = text.replace(/\n+/g, ' ').trim(); else { const c = compOf('r-' + s.id); c.text = c.text ? `${c.text}\n${text}` : text }
  if (narrow.matches) ui.paneOpen = false
  render(); const f = $('[data-k="reply"]') || $('[data-k="term"]'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length) }
}
const checkNow = s => { if (ui.checking) return; ui.checking = s.id; render(); later(1100, () => { ui.checking = null; ui.checked = 0 }) }
const signIn = x => { x.busy = true; render(); later(1400, () => { x.busy = false; delete x.broken; delete x.out; x.back = true; toast(`${x.name || NAME[x.src]} is connected again`) }) }
const newsPane = s => {
  const fresh = freshOf(s), old = itemsOf(s).filter(u => u.seen), src = sourcesOf(s), busy = ui.checking === s.id
  const item = u => h('article', { class: `up ${u.seen ? 'was' : ''}`, k: 'up-' + u.id, tabindex: u.seen ? null : '0', 'data-up': u.id, 'aria-label': `${u.who} ${didWhat(u)} in ${u.where}` },
    h('div', { class: 'uh' }, srcMark(u.src), h('p', {}, h('b', {}, u.who), ` ${didWhat(u)}`), h('span', { class: 'age' }, u.at)),
    h('p', { class: 'uw' }, `${NAME[u.src]}, ${u.where}`),
    u.code && h('div', { class: 'code' }, h('p', { class: 'cf' }, h('span', {}, u.code.file), h('span', {}, `line ${u.code.at}`)), u.code.lines.map(([n, t]) => h('div', { class: n === u.code.at ? 'at' : '' }, `${n} ${t}`))),
    u.kind === 'edit' ? u.diff && h('div', { class: 'code txtd' }, u.diff.map(([k, t]) => h('div', { class: k === '+' ? 'add' : k === '-' ? 'del' : '' }, `${k} ${t}`))) : h('p', { class: 'ub' }, u.text),
    !u.seen && h('div', { class: 'acts' }, h('button', { class: 'btn', k: 'send-' + u.id, onclick: () => toAgent(s, u) }, 'Send to agent', kb('S')), h('button', { class: 'btn bare', k: 'seen-' + u.id, onclick: () => markSeen([u]) }, 'Seen', kb('E'))))
  return [
    h('div', { class: 'uptop' }, h('div', {}, h('p', { class: 'sumline', role: 'status' }, fresh.length ? `${fresh.length} new` : 'Nothing new'), h('p', { class: 'sub' }, busy ? 'Checking now' : ui.checked ? `Checked ${ui.checked} min ago` : 'Checked just now')), h('button', { class: 'btn', k: 'checknow', disabled: busy, onclick: () => checkNow(s) }, busy && ico('spin', 'spin'), 'Check now')),
    h('div', { class: 'group' }, src.map(x => h('div', { class: 'srow' }, srcMark(x.src), h('div', {}, h('b', {}, x.where), x.broken ? h('small', { class: 'bad' }, x.broken) : h('small', {}, [x.title, x.total ? plural(x.total + itemsOf(s).filter(u => u.late && u.where === x.where && u.kind === 'comment').length, 'comment') : 'No comments yet'].filter(Boolean).join(', '))),
      x.broken ? h('button', { class: 'btn', k: 'fix-' + x.src, disabled: x.busy, onclick: () => signIn(x) }, x.busy ? 'Connecting' : 'Reconnect') : h('span', { class: 'stt' }, x.status || x.verdict)))),
    fresh.length > 0 && h('div', { class: 'ups' }, fresh.map(item), fresh.length > 1 && h('button', { class: 'txt allseen', k: 'allseen', onclick: () => markSeen(fresh) }, 'Mark all as seen')),
    old.length > 0 && h('details', { class: 'ups older', open: !fresh.length || ui.older, ontoggle: e => { ui.older = e.target.open } }, h('summary', {}, `Earlier, ${old.length}`), old.map(item)),
  ]
}

const agentsOf = s => (data.agents[s.id] ||= [])
const roomOf = s => ({ working: 'work', permission: 'perm', question: 'wait', error: 'err' })[s.state] || 'done'
const roomCache = new Map()
const building = s => {
  const l = agentsOf(s), key = roomOf(s) + l.map(a => a.id + a.room).join(), was = roomCache.get(s.id)
  if (was && was.key === key) return was.el
  const el = h('div', { class: 'rooms', svg: AgentRooms.svg(l.map((a, i) => ({ ...a, startedAt: i })), roomOf(s)), onclick: e => { const id = e.target.closest('[data-room]')?.dataset.room, a = l.find(x => x.id === id); if (a) openAgent(s, a) } })
  roomCache.set(s.id, { key, el }); return el
}
const light = (id, on) => document.querySelectorAll(`.rooms [data-room="${id}"]`).forEach(e => e.classList.toggle('ar-hl', on))
addEventListener('mouseover', e => { const r = e.target.closest?.('.rooms [data-room], .ag[data-ag]'), id = r?.dataset.room || r?.dataset.ag; if (id === ui.lit) return; if (ui.lit) { light(ui.lit, false); $(`.ag[data-ag="${ui.lit}"]`)?.classList.remove('lit') } ui.lit = id; if (id) { light(id, true); $(`.ag[data-ag="${id}"]`)?.classList.add('lit') } })
const toolNow = a => (a.room === 'done' ? `Finished in ${a.took}` : a.tools[a.step % a.tools.length])
const openAgent = (s, a) => { ui.dialog = { type: 'agent', s, a }; renderOver() }
const agentsBlock = s => {
  const l = agentsOf(s), on = l.filter(a => a.room !== 'done').length
  return h('section', { class: 'blk' }, h('h2', {}, 'Agents', h('small', {}, on ? `${on} helping now` : l.length ? `${l.length} finished` : 'Working alone')), building(s),
    l.map(a => h('button', { class: `ag ${a.room === 'done' ? 'off' : ''}`, k: 'ag-' + a.id, 'data-ag': a.id, onclick: () => openAgent(s, a) }, h('i', { style: `--c:var(${AgentRooms.hue(a.type)})` }), h('span', { class: 'ag-t' }, a.task, h('small', { 'data-tool': a.id }, toolNow(a))), h('span', { class: 'age' }, AgentRooms.label(a.type).replace('general-purpose', 'General').replace('code-review', 'Review')))))
}

// Claude Code reads its MCPs when it starts, so a change waits for a restart that keeps the conversation
const toolsOf = s => (data.tools[s.id] ||= T.mcps.map(m => ({ ...m, on: !m.off, was: !m.off })))
const changed = m => m.on !== m.was || m.back
const restart = s => {
  if (s.state === 'working' && ui.confirm !== 'rs-' + s.id) { ui.confirm = 'rs-' + s.id; render(); return }
  ui.confirm = null; const l = toolsOf(s); l.forEach(m => { m.was = m.on; m.back = false }); render(); toast(`Restarted with ${plural(l.filter(m => m.on && !m.out).length, 'MCP')}. Same conversation`)
}
const mcpBlock = s => {
  const l = toolsOf(s), wait = l.filter(changed), sure = ui.confirm === 'rs-' + s.id
  return h('section', { class: 'blk' }, h('h2', {}, 'MCPs', h('small', {}, `${l.filter(m => m.on && !m.out).length} of ${l.length} on`)),
    h('div', { class: 'group' }, l.map(m => h('label', { class: 'mrow' }, h('span', { class: `ml ${m.on && !m.out ? '' : 'dim'}` }, m.name, h('small', { class: m.out ? 'bad' : '' }, m.out ? 'Signed out' : changed(m) ? `${m.on ? 'On' : 'Off'} after a restart` : `${m.from}, ${m.tools} tools`)),
      m.out ? h('button', { class: 'btn', k: 'in-' + m.id, disabled: m.busy, onclick: e => { e.preventDefault(); signIn(m) } }, m.busy ? 'Connecting' : 'Reconnect') : h('input', { type: 'checkbox', class: 'sw', role: 'switch', k: 'mcp-' + m.id, 'aria-label': `${m.name} in this session`, checked: m.on, onchange: e => { m.on = e.target.checked; render() } })))),
    wait.length > 0 && h('div', { class: 'pend' }, h('p', {}, sure ? 'It is working. A restart stops this turn.' : 'Claude Code reads these when it starts.'), h('button', { class: 'btn main', k: 'restart', onclick: () => restart(s) }, sure ? 'Stop and restart' : 'Restart to apply')))
}
const fillReply = (s, t) => { compOf('r-' + s.id).text = t; if (narrow.matches) ui.paneOpen = false; render(); const f = $('[data-k="reply"]'); if (f) { f.focus(); f.setSelectionRange(t.length, t.length) } }
const pluginBlock = s => {
  const open = T.plugins.find(p => p.name === ui.plug)
  return h('section', { class: 'blk' }, h('h2', {}, 'Plugins', h('small', {}, `${T.plugins.filter(p => !p.off).length} on`)),
    h('div', { class: 'pills' }, T.plugins.map(p => h('button', { class: `pill ${p.off ? 'off' : ''}`, k: 'pl-' + p.name, disabled: p.off, title: p.off ? 'Off for this account' : 'See what it can run', 'aria-expanded': p.off ? null : String(ui.plug === p.name), onclick: () => { ui.plug = ui.plug === p.name ? null : p.name; render() } }, p.name))),
    open && h('div', { class: 'runs' }, open.run.map(c => h('button', { class: 'run', k: 'run-' + c, title: 'Put it in the reply', onclick: () => fillReply(s, c + ' ') }, h('span', { class: 'mono' }, c), ico('open')))))
}
const memoryBlock = s => {
  const p = proj(s.project), chain = [...T.memory.chain[p.account], [p.id, (T.memory.pages[p.id] || 0) + (ui.kept[p.id] || 0)]].filter(b => b[1]), last = T.memory.wrote[p.id]
  const send = () => { const t = (ui.note || '').trim(); if (!t) return $('[data-k="note"]')?.focus(); ui.note = null; talkOf(s).push({ role: 'tools', text: `Saved to ${p.id}: ${t}`, took: '' }); ui.kept[p.id] = (ui.kept[p.id] || 0) + 1; render(); toast(`Kept in the memory of ${p.id}`) }
  return h('section', { class: 'blk' }, h('h2', {}, 'Memory', h('button', { class: 'txt', k: 'remember', onclick: () => { ui.note = ui.note === null ? '' : null; render(); $('[data-k="note"]')?.focus() } }, ui.note === null ? 'Remember something' : 'Cancel')),
    ui.note !== null && h('div', { class: 'remember' }, h('input', { class: 'field', k: 'note', value: ui.note, placeholder: 'Payments retry at most three times', 'aria-label': 'What to remember', oninput: e => { ui.note = e.target.value }, onkeydown: e => { if (e.key === 'Enter') send(); if (e.key === 'Escape') { e.stopPropagation(); ui.note = null; render() } } }), h('button', { class: 'btn main', k: 'notesend', onclick: send }, 'Keep')),
    h('div', { class: 'chain' }, chain.map(([n, c]) => h('button', { class: 'brain', k: 'br-' + n, title: 'Open in Memory', onclick: () => go('page/Memory') }, h('b', {}, n), h('small', {}, plural(c, 'page'))))),
    last && h('p', { class: 'wrote' }, `Last kept, ${last[1]} ago: ${last[0]}`))
}
const second = s => {
  const had = data.sessions.find(x => x.of === s.id); if (had) return go(sessTo(had.id))
  const id = 'n' + ui.n++; data.sessions.unshift({ id, of: s.id, project: s.project, type: 'review', title: `Second opinion on #${s.pr.n}`, ticket: `PR #${s.pr.n}`, harness: 'Codex', model: 'gpt', state: 'working', since: 'now', says: `Reading #${s.pr.n}`, branch: s.branch, pr: { ...s.pr, status: 'Needs review' }, context: 4, tokens: '20k', cost: '', extra: '' })
  render(); toast(`Codex is reading #${s.pr.n}`)
}
const prBlock = s => s.pr && h('section', { class: 'blk' }, h('h2', {}, `Pull request #${s.pr.n}`, h('small', {}, s.pr.status)), h('p', { class: 'sub' }, s.files && `${s.files} files, `, s.add && h('span', { class: 'plus' }, `+${s.add} `), s.del && h('span', { class: 'minus' }, `-${s.del}`), s.pr.status === 'Ready to merge' && '. Checks pass, no conflicts'),
  h('div', { class: 'acts' }, readyButtons(s), s.type === 'review' && s.pr.status === 'Needs review' && h('button', { class: 'btn main', k: 'approve', onclick: () => { s.pr.status = 'Approved'; render(); toast(`Approved #${s.pr.n}`) } }, `Approve #${s.pr.n}`), s.type === 'task' && s.pr.status !== 'Merged' && h('button', { class: 'btn', k: 'second', onclick: () => second(s) }, 'Second opinion')),
  s.type === 'review' && s.pr.status === 'Needs review' && h('label', { class: 'mrow auto' }, h('span', { class: 'ml' }, 'Approve when my changes are in', h('small', {}, s.auto ? 'Checks each of your comments when a commit arrives' : 'Off')), h('input', { type: 'checkbox', class: 'sw', role: 'switch', k: 'auto', 'aria-label': 'Approve when my changes are in', checked: !!s.auto, onchange: e => { s.auto = e.target.checked; render() } })))
const linksBlock = s => {
  const out = (k, l) => h('button', { class: 'btn', k, onclick: () => toast(`Opens ${l}`) }, l), src = sourcesOf(s).find(x => x.src !== 'github'), l = [src && out('ln-t', NAME[src.src]), proj(s.project).repo && out('ln-g', 'GitHub'), s.branch && out('ln-e', 'Editor')].filter(Boolean)
  return l.length > 0 && h('section', { class: 'blk' }, h('h2', {}, 'Open in'), h('div', { class: 'acts' }, l))
}
const figures = s => (s.context || s.tokens) && h('div', { class: 'figs' }, h('div', { title: 'It compacts at 80%' }, h('b', {}, `${s.context}%`), meter(s.context), h('small', {}, 'Context')), s.tokens && h('div', {}, h('b', {}, s.tokens), h('small', {}, 'Tokens')), s.cost && h('div', {}, h('b', {}, s.cost), h('small', {}, 'Cost')))

// news slides in where you are, unless you are already looking at it
let noteT
const notice = (s, u) => {
  if (ui.route.v === 'session' && ui.route.id === s.id && ui.paneOpen && paneOf(s) === 'news') return
  clearTimeout(noteT); const box = $('#notice'), shut = () => box.replaceChildren()
  box.replaceChildren(h('div', { class: 'nt' }, srcMark(u.src), h('button', { class: 'nb', onclick: () => { shut(); openNews(s) } }, h('b', {}, `${u.who} ${didWhat(u)}`), h('span', {}, `${u.where}, ${s.project}`)), h('button', { class: 'icon', 'aria-label': 'Close', onclick: shut }, ico('x'))))
  noteT = setTimeout(shut, 9000)
}
const openNews = s => { const show = () => { ui.pane = 'news'; ui.paneOpen = true; render() }; ui.route.v === 'session' && ui.route.id === s.id ? show() : go(sessTo(s.id), show, { move: ui.route.v === 'start' }) }
for (const x of T.incoming) setTimeout(() => { const s = sess(x.sid); if (!s || s.archived) return; itemsOf(s).unshift({ ...x.item, late: true }); ui.checked = 0; render(); notice(s, x.item) }, x.after)
setInterval(() => { ui.checked = (ui.checked + 1) % 3; if (ui.route.v === 'session' && paneOf(sess(ui.route.id)) === 'news') render() }, 60000)
setInterval(() => { for (const l of Object.values(data.agents)) for (const a of l) if (a.room !== 'done') { a.step++; a.uses++; const e = $(`[data-tool="${a.id}"]`); if (e) e.textContent = toolNow(a) } }, 2800)
setTimeout(() => { const a = agentsOf(sess('s4')).find(x => x.id === 'a7'); if (a) { a.room = 'done'; render() } }, 24000)

const panesOf = s => [s.id === 's1' && ['changes', 'Changes', 'D', 'diff'], !s.branch && proj(s.project).material.length > 0 && ['read', 'Material', 'D', 'brief'], sourcesOf(s).length > 0 && ['news', 'Updates', 'U', 'bell'], s.harness !== 'Codex' && ['term', 'Terminal', 'T', 'term'], ['facts', 'Session', 'I', 'info']].filter(Boolean)
// a session with nothing to show yet keeps the whole width for the conversation
const hasWork = s => ['changes', 'read'].includes(panesOf(s)[0][0]) || !!(s.pr || s.subagents || (s.type === 'loop' && !s.old))
const paneOf = s => { const l = panesOf(s); if (!ui.pane && freshOf(s).length > 0 && s.state === 'unread') return 'news'; return l.some(x => x[0] === ui.pane) ? ui.pane : s.old ? 'facts' : ['term', 'news'].includes(l[0][0]) ? 'facts' : l[0][0] }
const showPane = id => { const s = sess(ui.route.id); if (!panesOf(s).some(x => x[0] === id)) return; if (ui.paneOpen && paneOf(s) === id && ui.pane === id) { ui.paneOpen = false; ui.full = false } else { ui.pane = id; ui.paneOpen = true } render() }
const paneTabs = (s, cur) => cur && panesOf(s).length === 1 ? h('p', { class: 'only' }, panesOf(s)[0][1]) : h('div', { class: 'seg', role: 'tablist', 'aria-label': 'What this session made' }, panesOf(s).map(([id, l, key]) => h('button', { role: 'tab', k: 'pane-' + id, 'aria-selected': String(cur === id), onclick: () => { ui.pane = id; ui.paneOpen = true; render() } }, l, id === 'news' && (count(s) || (brokenOf(s) && h('span', { class: 'warn', title: brokenOf(s).broken }, h('span', { class: 'sr' }, brokenOf(s).broken), h('span', { 'aria-hidden': 'true' }, '!')))), kb(key))))
const pane = s => {
  const cur = paneOf(s), p = proj(s.project), body = []
  if (cur === 'changes') body.push(h('p', { class: 'sumline' }, plural(D.diff.length, 'file') + ' changed'), h('p', { class: 'sub' }, h('span', { class: 'mono' }, s.branch), s.pr ? `, pull request #${s.pr.n}` : s.canPr ? ', committed' : ', not committed'), s.canPr && h('div', { class: 'acts', style: 'margin-bottom:20px' }, readyButtons(s)),
    D.diff.map(f => h('section', { class: 'file' }, h('h3', {}, h('span', { title: f.file }, f.file.split('/').pop()), h('span', { class: 'plus' }, '+' + f.add), h('span', { class: 'minus' }, '-' + f.del)), h('div', { class: 'code', tabindex: '0', 'aria-label': f.file }, f.lines.map(([k, t]) => h('div', { class: k === '+' ? 'add' : k === '-' ? 'del' : '' }, k + ' ' + t))))))
  if (cur === 'read') { const ids = s.used || (s.id === 's2' ? ['m1', 'm2', 'm3'] : []), list = ids.map(i => p.material.find(m => m.id === i)).filter(Boolean)
    body.push(h('p', { class: 'sumline' }, list.length ? 'What this session read' : 'It read the brief'), h('p', { class: 'sub' }, h('button', { class: 'txt', onclick: () => go(homeOf(p.id)) }, 'The brief'), list.length ? ' and these' : ' and nothing else from the material'), h('div', { class: 'things' }, list.map(m => h('figure', { class: 'thing' }, h('button', { class: 'rest', 'aria-label': `Look at ${m.title}`, onclick: e => look(m, e.currentTarget) }, thing(m)), h('figcaption', { class: 'cap' }, h('span', { class: 'ti' }, m.title), readLine(p, m)))))) }
  if (cur === 'news') body.push(newsPane(s))
  if (cur === 'facts') {
    const f = (k, v) => v && [h('dt', {}, k), h('dd', {}, v)], claude = s.harness === 'Claude Code'
    body.push(
      !s.old && figures(s), claude && !s.old && agentsBlock(s), prBlock(s),
      s.type === 'loop' && !s.old && h('section', { class: 'blk' }, h('h2', {}, 'Round 4 of 10'), meter(40), h('p', { class: 'sub', style: 'margin-top:8px' }, '2 mismatches left')),
      !s.old && linksBlock(s), claude && !s.old && [mcpBlock(s), pluginBlock(s), memoryBlock(s)],
      h('section', { class: 'blk' }, h('h2', {}, 'This session'), h('dl', { class: 'facts' }, f('Kind', TYPE[s.type]), f('Agent', `${s.harness}, ${s.model}`), f('Account', p.account), f('Ticket', s.type !== 'review' && s.ticket), f('Branch', s.branch && h('span', { class: 'mono' }, s.branch)), f('Base', s.branch && h('span', { class: 'mono' }, p.base)), f('Database', s.type === 'task' && p.env && h('span', { class: 'mono' }, `${p.id}_${s.id}`)), f('Stack', T.stack[p.id]), f('On disk', s.disk), f('Last seen', s.since))))
  }
  return h('aside', { class: `sheet pane ${ui.full ? 'full' : ''} ${cur === 'term' ? 'terms' : ''}`, 'aria-label': 'What this session made' }, h('header', { class: 'bar' }, paneTabs(s, cur), h('div', { class: 'br' },
    h('button', { class: 'icon widepane', k: 'full', title: ui.full ? 'Show the conversation (F)' : 'Give it the whole width (F)', 'aria-label': ui.full ? 'Show the conversation' : 'Give it the whole width', onclick: () => { ui.full = !ui.full; render() } }, ico('full'), kb('F')), h('button', { class: 'icon', k: 'closepane', title: 'Close (\\)', 'aria-label': 'Close this pane', onclick: () => { ui.paneOpen = false; ui.full = false; render() } }, ico('x'), kb('\\')))),
    cur === 'term' ? termBox(s) : h('div', { class: 'scroll', 'data-scroll': 'pane-' + s.id + cur }, h('div', { class: 'pb' }, body)))
}
const session = s => {
  const codex = s.harness === 'Codex', c = compOf('r-' + s.id), withPane = ui.paneOpen
  const send = () => { const t = c.text.trim(); if (!t) return $('[data-k="reply"]')?.focus(); c.text = ''; say(s.id, t); $('[data-k="reply"]')?.focus() }
  const sub = [s.type !== 'review' && s.ticket, `${s.harness}, ${s.model}`].filter(Boolean)
  return h('main', { class: `view sess ${withPane ? 'with' : ''} ${withPane && ui.full ? 'full' : ''} ${codex ? 'codex' : ''}` },
    h('section', { class: 'sheet centre' }, bar([h('h1', {}, s.title), h('p', { class: 'meta' }, !needs(s) && h('span', { class: `now st-${s.state}` }, glyph(s.state), WORD[s.state]), sub.map(x => h('span', { class: 'who' }, x)))],
      !withPane && paneTabs(s, null), !withPane && h('button', { class: 'icon only-s', k: 'openpane', 'aria-label': `Open ${panesOf(s).find(x => x[0] === paneOf(s))[1].toLowerCase()}`, onclick: () => { ui.paneOpen = true; render() } }, ico(panesOf(s).find(x => x[0] === paneOf(s))[3])), s.state !== 'done' && h('button', { class: 'btn done', k: 'finish', title: 'Close this session', 'aria-label': 'Mark as done', onclick: () => finish(s.id) }, ico('check'), h('span', { class: 'lab' }, 'Done'))),
      codex ? termBox(s) : h('div', { class: 'scroll', 'data-scroll': 'talk-' + s.id, 'data-end': true }, h('div', { class: 'talk' }, talkOf(s).map(m => message(s, m)), s.state === 'unread' && s.canPr && !withPane && h('div', { class: 'acts' }, readyButtons(s)))),
      !codex && h('div', { class: 'float' }, h('div', { class: 'comp reply' }, h('div', { class: 'line' }, area('reply', c.text, s.state === 'question' ? 'Or answer in your own words' : s.old ? 'Write to pick it up again' : `Reply to ${s.harness}`, '', v => { c.text = v; wake(v) }, { onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }, label: 'Reply' }), mic('reply', c), sendButton('send', 'Send', c, send))))),
    withPane && pane(s))
}

/* ---------- every session, by project ---------- */
const FILTERS = [['all', 'All'], ['week', 'Over a week'], ['left', 'Unfinished'], ['archived', 'Archived']]
const sessionsView = () => {
  const words = ui.q.toLowerCase().split(/\s+/).filter(Boolean)
  const hit = s => (ui.filter === 'archived' ? s.archived : !s.archived) && (ui.filter !== 'week' || days(s) > 7) && (ui.filter !== 'left' || ['Changes not committed', 'Stopped halfway'].includes(s.says)) && words.every(w => `${s.title} ${s.project} ${s.says} ${s.harness} ${s.ticket || ''}`.toLowerCase().includes(w))
  const list = data.sessions.filter(hit), ok = list.filter(s => safe(s, ui.age)), sel = [...ui.sel].map(sess).filter(s => s && !s.archived), gb = l => l.reduce((a, s) => a + (parseFloat(s.disk) || 0), 0)
  const old = data.sessions.filter(s => !s.archived && group(s) === 'quiet'), gone = data.sessions.filter(s => s.archived).length, risky = sel.filter(s => s.says === 'Changes not committed').length
  const toggle = (s, on) => { on ? ui.sel.add(s.id) : ui.sel.delete(s.id); render() }
  const head = ui.filter === 'archived' ? (gone ? `${plural(gone, 'session')} archived` : 'Nothing archived') : 'All sessions'
  return h('main', { class: 'view all' }, h('section', { class: 'sheet centre' }, bar(small(head)),
    h('div', { class: 'scroll', 'data-scroll': 'all' }, h('div', { class: 'tab' }, h('h1', {}, head), ui.filter !== 'archived' && h('p', { class: 'goal' }, `${old.length} are quiet and hold ${gb(old).toFixed(1)} GB`),
      h('div', { class: 'sbar' }, h('div', { class: 'search' }, ico('search'), h('input', { class: 'field', k: 'q', type: 'text', value: ui.q, placeholder: 'Title, project, ticket or outcome', 'aria-label': 'Search sessions', oninput: e => { ui.q = e.target.value; render() } })), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Which sessions' }, FILTERS.map(([k, l]) => h('button', { role: 'radio', k: 'f-' + k, 'aria-checked': String(ui.filter === k), onclick: () => { ui.filter = k; render() } }, l)))),
      !list.length && h('p', { class: 'lead' }, ui.filter === 'archived' && !words.length ? 'Sessions you archive come here with their conversation, and can come back.' : 'No session matches. Try fewer words.'),
      data.projects.map(p => { const mine = list.filter(s => s.project === p.id).sort((a, b) => (group(a) === 'quiet') - (group(b) === 'quiet') || days(a) - days(b)); if (!mine.length) return null; const can = mine.filter(s => safe(s, ui.age)), allOn = can.length > 0 && can.every(s => ui.sel.has(s.id))
        return h('section', { class: 'block' }, h('div', { class: 'bh' }, tile(p), h('button', { class: 'pj', k: 'sd-' + p.id, onclick: () => go(homeOf(p.id)) }, p.id), can.length > 0 && h('button', { class: 'lk', k: 'ss-' + p.id, onclick: () => { can.forEach(s => (allOn ? ui.sel.delete(s.id) : ui.sel.add(s.id))); render() } }, allOn ? 'Clear these' : `Select ${can.length} safe`)),
          mine.map(s => { const q = group(s) === 'quiet', on = ui.sel.has(s.id)
            return h('div', { class: `x ${on ? 'sel' : ''}` }, s.archived ? h('span') : q ? h('label', {}, h('input', { type: 'checkbox', k: 'c-' + s.id, checked: on, 'aria-label': `Select ${s.title}`, onchange: e => toggle(s, e.target.checked) })) : h('span', { class: 'gl' }, glyph(s.state)), h('button', { class: 't', 'data-row': true, 'data-sid': q && !s.archived ? s.id : null, k: 'x-' + s.id, onclick: () => go(sessTo(s.id)) }, s.title), h('span', { class: `hm ${s.says === 'Changes not committed' ? 'ink' : ''}`, title: s.says }, s.says), h('span', { class: 'num hm' }, s.disk || ''), s.archived ? h('button', { class: 'txt', onclick: () => { s.archived = false; render(); toast(`${s.title} is back in ${p.id}`) } }, 'Restore') : h('span', { class: 'num' }, s.since)) })) }))),
    ui.filter !== 'archived' && (sel.length > 0 || ok.length > 0) && h('div', { class: 'float' }, h('div', { class: 'comp bulk' }, sel.length ? [h('span', { class: 'grow' }, h('b', {}, `${sel.length} selected, ${gb(sel).toFixed(1)} GB`), risky ? ` ${plural(risky, 'has', 'have')} changes not committed` : ' Conversations are kept'), h('button', { class: 'btn bare', k: 'clearsel', onclick: () => { ui.sel.clear(); render() } }, 'Clear'), h('button', { class: 'btn main', k: 'arch', onclick: () => archive(sel.map(s => s.id)) }, `Archive ${sel.length}`, kb('E'))]
      : [h('label', { class: 'grow agepick' }, `${ok.length} safe to archive, quiet for over`, h('select', { class: 'pick', k: 'age', 'aria-label': 'Quiet for over', onchange: e => { ui.age = +e.target.value; render() } }, [[2, '2 days'], [7, 'a week'], [30, 'a month']].map(([v, l]) => { const o = h('option', { value: String(v) }, l); o.selected = v === ui.age; return o }))), h('button', { class: 'btn', k: 'selsafe', title: 'Nothing uncommitted in any of them', onclick: () => { ok.forEach(s => ui.sel.add(s.id)); render() } }, `Select ${ok.length}`)]))))
}

/* ---------- the other pages keep the same skeleton ---------- */
const ABOUT = { Agents: 'Which agent and model each kind of session starts on.', Skills: 'Skills and plugins for each account and project.', Prototypes: 'Design frames, and the agents working in them.', QA: 'Pull requests that need a person to look.', Memory: 'What agents have written down, by project.', Infra: 'Containers, images and databases, matched to sessions.', Phone: 'Answer from your phone, and which devices may.', Today: 'A daily digest of what moved.', Rady: 'Every project on one board, by who it waits on.', 'Next release': 'What ships next and who it waits on.' }
const navRow = (n, on) => h('button', { class: `nav plain ${on ? 'on' : ''}`, k: 'pg-' + n, 'data-row': true, 'aria-current': on ? 'page' : null, onclick: () => go(n === 'Accounts' ? 'accounts' : 'page/' + n) }, h('span', { class: 'n' }, n))
const pageView = id => {
  const acc = id === 'Accounts' && ['studio', 'personal'].map(a => { const mine = data.projects.filter(p => p.account === a)
    return h('section', { class: 'acct' }, h('h2', {}, a[0].toUpperCase() + a.slice(1)), h('div', { class: 'group' }, D.limits.map((l, i) => l.account === a && h('div', { class: 'lim' }, h('span', { class: 'nm' }, l.harness, h('small', {}, l.window === '5 h' ? 'Every 5 hours' : 'Every 7 days')), meter(l.pct), h('span', { class: 'pc' }, l.pct + '%'), h('label', {}, h('input', { type: 'radio', name: 'pin', k: 'pin-' + i, checked: tightest() === l, onchange: () => { ui.pin = i; render() } }), h('span', { class: 'pinl' }, 'In the sidebar'))))),
      h('p', { class: 'uses' }, 'Used by ', mine.map((p, i) => [i === 0 ? '' : i === mine.length - 1 ? ' and ' : ', ', h('button', { k: 'u-' + p.id, onclick: () => go(homeOf(p.id)) }, p.id)]))) })
  return h('main', { class: 'view pages' }, h('section', { class: 'sheet centre' }, bar(small(id)), h('div', { class: 'scroll', 'data-scroll': 'page' }, h('div', { class: 'tab pg' }, h('h1', {}, id), acc ? [h('p', { class: 'goal' }, 'What each account has used of its limits'), acc] : [h('p', { class: 'goal' }, ABOUT[id]), h('p', { class: 'lead' }, 'This page keeps today’s content. This proposal does not redraw it.')]))))
}

/* ---------- dialogs ---------- */
const openLink = (pid, pending) => { ui.dialog = { type: 'link', pid, pending, mode: 'new', owner: 'example', name: pid, vis: 'Private', existing: '', base: 'main', off: new Set(['file', 'link']) } }
const openPalette = () => { ui.dialog = { type: 'pal', q: '', i: 0 }; renderOver() }
const close = () => { const l = ui.route.link; ui.dialog = null; renderOver(); if (l) { ui.route.link = false; go('project') } }
const carryRows = p => {
  const n = k => p.material.filter(m => k.includes(m.kind)).length, r = []
  if (p.body || p.goal) r.push(['brief', 'The brief', 'docs/brief.md'])
  if (p.decisions.length) r.push(['dec', plural(p.decisions.length, 'decision'), 'docs/decisions.md'])
  if (n(['capture'])) r.push(['capture', plural(n(['capture']), 'capture'), 'docs/captures/'])
  if (n(['note'])) r.push(['note', plural(n(['note']), 'note'), 'docs/notes.md'])
  if (n(['link', 'notion', 'figma'])) r.push(['link', plural(n(['link', 'notion', 'figma']), 'link'), 'docs/links.md'])
  if (n(['file'])) r.push(['file', plural(n(['file']), 'file'), 'docs/files/'])
  return r
}
const doLink = d => {
  const p = proj(d.pid), repo = d.mode === 'new' ? `${d.owner}/${(d.name.trim() || p.id)}` : d.existing.trim()
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { $('[data-k="existing"]')?.focus(); d.err = 'Write it as owner/name'; renderOver(); return }
  const carry = carryRows(p).filter(r => !d.off.has(r[0])), c = compOf(p.id)
  Object.assign(p, { repo, base: d.base.trim() || 'main', env: true }); ui.fresh = p.id; ui.dialog = null; ui.route.link = false; renderOver()
  if (carry.length) {
    const id = 'n' + ui.n++, what = carry.map(r => r[1].toLowerCase()).join(', '), branch = 'task/bring-the-brief-in'
    data.sessions.unshift({ id, project: p.id, type: 'task', title: 'Bring the brief into the repository', harness: 'Claude Code', model: 'opus', state: 'working', since: 'now', says: `Copying ${what}`, branch, pr: null, context: 3, tokens: '12k', cost: '' })
    data.talk[id] = [{ role: 'you', at: 'now', text: `Copy into ${repo}: ${what}.` }, { role: 'tools', text: `Writing ${carry.map(r => r[2]).join(', ')}`, took: '', live: true }]
    later(3500, () => { const t = data.talk[id]; t[1].live = false; t[1].text = t[1].text.replace('Writing', 'Wrote'); t.push({ role: 'agent', at: 'now', text: 'The project’s own documents are in the repository. Pull request #1 has them, and nothing else.' }); patch(id, { state: 'unread', says: 'Pull request #1 has the project’s documents', files: carry.length, pr: { n: 1, status: 'Ready to merge' } }) })
  }
  if (d.pending && c.text.trim()) { begin(p.id, c); toast(`Linked ${repo}. Your session starts on its own branch`) } else { go(homeOf(p.id)); $('.doc')?.parentElement.scrollTo(0, 0); toast(`Linked ${repo}. The page stays as it was`) }
  setTimeout(() => { ui.fresh = null }, 900)
}
const DIALOG = {
  link: d => {
    const p = proj(d.pid), tab = (m, l) => h('button', { role: 'radio', k: 'lm-' + m, 'aria-checked': String(d.mode === m), onclick: () => { d.mode = m; d.err = ''; renderOver() } }, l)
    const lab = (l, el) => h('label', { class: 'lab' }, l, el), f = (key, ph, extra = {}) => h('input', { class: 'field mono', k: key, value: d[key], placeholder: ph, oninput: e => { d[key] = e.target.value; const b = $('[data-k="dolink"]'); if (b) b.textContent = cta() }, ...extra })
    const cta = () => (d.mode === 'new' ? `Create ${d.owner}/${d.name || p.id}` : 'Link this repository'), rows = carryRows(p)
    return h('dialog', { 'aria-label': 'Link a repository' }, h('form', { class: 'dl', method: 'dialog', onsubmit: e => { e.preventDefault(); doLink(d) } }, h('h2', {}, 'Link a repository'), h('p', {}, `${p.title} stays the same page. It gains branches, changes and pull requests.`),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Which repository' }, tab('new', 'Create a new one'), tab('old', 'Use one I have')),
      d.mode === 'new' ? h('div', { class: 'two' }, lab('Name', f('name', p.id)), lab('Who can see it', h('select', { class: 'pick', k: 'vis', onchange: e => { d.vis = e.target.value } }, ['Private', 'Public'].map(v => { const o = h('option', {}, v); o.selected = v === d.vis; return o })))) : h('div', { class: 'two' }, lab(d.err || 'Repository', [f('existing', 'owner/name', { list: 'repos', 'aria-invalid': d.err ? 'true' : null }), h('datalist', { id: 'repos' }, data.projects.filter(x => x.repo).map(x => h('option', { value: x.repo })))]), lab('Branches start from', f('base', 'main'))),
      rows.length > 0 && [h('h3', {}, 'Copy into it'), h('div', { class: 'carry' }, rows.map(([k, l, path]) => h('label', {}, h('input', { type: 'checkbox', k: 'ca-' + k, checked: !d.off.has(k), onchange: e => { e.target.checked ? d.off.delete(k) : d.off.add(k) } }), l, h('span', { class: 'mono' }, path)))), h('p', { class: 'fine' }, 'They arrive as a pull request you can read first. Conversations stay in Orky.')],
      h('div', { class: 'end' }, h('button', { class: 'btn bare', type: 'button', k: 'cancel', onclick: close }, 'Cancel'), h('button', { class: 'btn main', type: 'submit', k: 'dolink' }, cta()))))
  },
  agent: ({ s, a }) => h('dialog', { class: 'agent', 'aria-label': a.task }, h('div', { class: 'dl' }, h('h2', {}, a.task), h('p', {}, `${AgentRooms.label(a.type).replace('general-purpose', 'General')}, ${a.room === 'done' ? `finished in ${a.took}` : 'working'}, ${a.uses} tool uses`),
    h('h3', {}, 'What it was asked'), h('p', { class: 'said' }, `${a.task}. Report the files and what you found. Do not change anything outside ${proj(s.project).id}.`),
    h('h3', {}, 'What it did'), h('ol', { class: 'steps' }, (a.tools ? a.tools.slice(0, (a.step % a.tools.length) + 1) : ['Glob src/**', 'Read 4 files', 'Grep useFocusTrap']).map(t => { const [n, ...r] = t.split(' '); return h('li', {}, h('b', {}, n), h('span', { class: 'mono' }, r.join(' '))) })),
    a.room === 'done' && [h('h3', {}, 'Its answer'), h('p', { class: 'said' }, 'Done. The list is in the conversation, with the file and line of each one.')],
    h('div', { class: 'end' }, h('button', { class: 'btn', k: 'agclose', onclick: close }, 'Close')))),
  setup: ({ p }) => {
    const r = (l, sub, el) => h('div', { class: 'mrow' }, h('span', { class: 'ml' }, l, h('small', {}, sub)), el), sw = (k, l) => h('input', { type: 'checkbox', class: 'sw', role: 'switch', k: 'su-' + k, 'aria-label': l, checked: p[k] !== false, onchange: e => { p[k] = e.target.checked; renderOver() } })
    const chain = [...T.memory.chain[p.account].map(b => b[0]), T.memory.pages[p.id] && p.id].filter(Boolean)
    return h('dialog', { class: 'setup', 'aria-label': `How ${p.title} runs` }, h('div', { class: 'dl' }, h('h2', {}, `How ${p.title} runs`), h('p', {}, 'New sessions start with this.'), h('div', { class: 'group' },
      r('Account', p.account, h('button', { class: 'btn', k: 'su-acc', onclick: () => go('accounts') }, 'Open')),
      p.repo && r('Base branch', 'New branches start here', h('input', { class: 'field mono', k: 'su-base', value: p.base, 'aria-label': 'Base branch', onchange: e => { p.base = e.target.value.trim() || p.base; renderOver() } })),
      r('Start instructions', 'Every new session reads them first', h('button', { class: 'btn', k: 'su-ins', onclick: () => { close(); $('[data-k="body"]')?.focus() } }, 'Edit')),
      r('MCPs', `${T.mcps.filter(m => !m.off && !m.out).map(m => m.name).slice(0, 3).join(', ')} and more`, h('button', { class: 'btn', k: 'su-mcp', onclick: () => go('page/Skills') }, 'Choose')),
      r('Memory', chain.join(', then '), h('button', { class: 'btn', k: 'su-mem', onclick: () => go('page/Memory') }, 'Open')),
      p.repo && r('A database for each session', p.env ? 'Copied from the project’s own' : 'Off', sw('env', 'A database for each session'))),
      h('div', { class: 'end' }, h('button', { class: 'btn main', k: 'su-done', onclick: close }, 'Done'))))
  },
  menu: () => h('dialog', { class: 'menu', 'aria-label': 'Pages and limits' }, h('div', { class: 'dl' },
    h('div', { class: 'cols' }, h('div', {}, h('h2', {}, 'Pages'), D.pages.map(n => navRow(n, ui.route.id === n))), h('div', {}, h('h2', {}, 'Modules'), D.modules.map(n => navRow(n, ui.route.id === n)), h('h2', { class: 'sec' }, 'Limits'), D.limits.map(l => h('div', { class: 'mlim' }, h('span', {}, l.harness, h('small', {}, `${l.account}, ${l.window}`)), h('span', { class: 'pc' }, l.pct + '%'), meter(l.pct))))),
    h('details', { class: 'keysec' }, h('summary', {}, 'Keys. Hold Option to see them in place'), h('div', { class: 'keylist' }, [['Answer what waits', '1 2 3'], ['Next one that waits', 'Space'], ['Back to where you were', 'Esc'], ['Move and open', 'J K ↵'], ['Brief', 'B'], ['New session', 'C'], ['Changes or material', 'D'], ['Terminal', 'T'], ['Updates', 'U'], ['Send an update, or mark it seen', 'S E'], ['Session details', 'I'], ['Whole width', 'F'], ['Open or close the pane', '\\'], ['Write a reply', 'R'], ['Search', '/'], ['New project', 'N'], ['Home', '0'], ['Sidebar', '['], ['Undo', 'U']].map(([a, b]) => h('div', {}, a, h('span', {}, b.split(' ').map(x => [h('kbd', {}, x), ' '])))))))),
  look: d => { const m = d.m, pic = m.src || SHOTS[m.id]; return h('dialog', { class: `look ${pic ? 'pict' : ''}`, 'aria-label': m.title }, h('div', { class: 'lk-in' }, pic ? shot(m) : thing(m)), h('div', { class: 'lk-bar' }, h('div', {}, h('b', {}, m.title), h('span', {}, `${m.from === 'You' ? 'You wrote it' : m.from}. ${readable(m)[2]}`), !pic && m.kind !== 'note' && m.note && h('span', {}, m.note)), h('button', { class: 'icon', autofocus: true, 'aria-label': 'Close', onclick: close }, ico('x')))) },
  pal: d => {
    const words = d.q.toLowerCase().split(/\s+/).filter(Boolean), m = t => words.every(w => t.toLowerCase().includes(w)), items = []
    const push = (hue, i, t, sub, to) => { if (m(`${t} ${sub}`)) items.push({ hue, i, t, sub, to }) }
    ;[...data.sessions].filter(s => !s.archived && group(s) !== 'quiet').forEach(s => push(proj(s.project).hue, s.type === 'general' ? 'talk' : s.type === 'review' ? 'pr' : 'build', s.title, `${s.project}, ${WORD[s.state].toLowerCase()}`, sessTo(s.id)))
    data.projects.forEach(p => push(p.hue, 'home', p.id, p.goal, homeOf(p.id)))
    if (words.length) { data.sessions.filter(s => !s.archived && group(s) === 'quiet').forEach(s => push(proj(s.project).hue, 'talk', s.title, `${s.project}, ${s.says.toLowerCase()}, ${s.since}`, sessTo(s.id)))
      data.projects.forEach(p => { p.material.forEach(x => push(p.hue, x.kind, x.title, `material in ${p.id}`, homeOf(p.id))); p.decisions.forEach(x => push(p.hue, 'check', x.text, `decided in ${p.id}`, homeOf(p.id))) }); [...D.pages, ...D.modules].forEach(n => push(0, 'pages', n, 'page', n === 'Accounts' ? 'accounts' : 'page/' + n)) }
    push(0, 'search', 'Every session', 'find old ones, archive many', 'sessions')
    const list = items.slice(0, 40); d.i = Math.max(0, Math.min(d.i, list.length - 1))
    const run = x => x && go(x.to)
    return h('dialog', { class: 'pal', 'aria-label': 'Search everything' }, h('div', { class: 'q' }, ico('search'), h('input', { k: 'palq', value: d.q, placeholder: 'Sessions, projects, material, decisions, pages', 'aria-label': 'Search everything', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list', 'aria-activedescendant': list.length ? 'pal-' + d.i : null, oninput: e => { d.q = e.target.value; d.i = 0; renderOver() }, onkeydown: e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); d.i += e.key === 'ArrowDown' ? 1 : -1; renderOver() } if (e.key === 'Enter') { e.preventDefault(); run(list[d.i]) } } })),
      h('ul', { id: 'pal-list', role: 'listbox' }, list.map((x, i) => h('li', { role: 'presentation' }, h('button', { class: 'o', role: 'option', id: 'pal-' + i, tabindex: '-1', 'aria-selected': String(i === d.i), onclick: () => run(x) }, h('span', { class: 'c' }, ico(x.i)), h('span', { class: 't' }, x.t), h('small', {}, x.sub)))), !list.length && h('li', { class: 'lead' }, 'Nothing matches. Try one word.')))
  },
}

/* ---------- render, keeping focus and scroll ---------- */
const keep = root => { const a = document.activeElement, k = root.contains(a) && a.dataset?.k; let sel = null; try { sel = k && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null } catch { sel = null } return () => { if (!k) return; const n = root.querySelector(`[data-k="${CSS.escape(k)}"]`); if (n) { n.focus({ preventScroll: true }); try { if (sel && sel[0] !== null) n.setSelectionRange(...sel) } catch { /* not a text field */ } } } }
const under = e => { const s = e.closest?.('.sheet'); if (s && e.classList.contains('scroll')) s.classList.toggle('scrolled', e.scrollTop > 10) }
addEventListener('scroll', e => { if (e.target instanceof Element) under(e.target) }, true)
// what floats over a page never hides its end: the page is padded by the height of the composer
const sized = new ResizeObserver(l => l.forEach(({ target }) => { const s = target.closest('.sheet'), e = s && $('.scroll', s); if (!e) return; const end = 'end' in e.dataset && e.scrollHeight - e.scrollTop - e.clientHeight < 40; s.style.setProperty('--fh', target.offsetHeight + 'px'); if (end) e.scrollTop = e.scrollHeight }))
function render(moved) {
  const app = $('#app'), back = keep(app), pos = new Map([...app.querySelectorAll('[data-scroll]')].map(e => [e.dataset.scroll, [e.scrollTop, e.scrollHeight - e.scrollTop - e.clientHeight < 40]]))
  const r = ui.route
  const view = r.v === 'start' ? start() : r.v === 'project' ? homeView(proj(r.id)) : r.v === 'new' ? homeView(ui.draft) : r.v === 'session' ? session(sess(r.id)) : r.v === 'sessions' ? sessionsView() : pageView(r.id)
  drawing = true
  app.className = `${isSlim() ? 'slim' : ''} ${ui.side ? 'drawer' : ''}`; app.replaceChildren(side(), h('div', { class: 'scrim', onclick: toggleSide }), h('div', { class: 'stage' }, view, dock()))
  drawing = false
  app.querySelectorAll('[data-auto]').forEach(fit)
  sized.disconnect(); app.querySelectorAll('.sheet > .float').forEach(f => { f.closest('.sheet').style.setProperty('--fh', f.offsetHeight + 'px'); sized.observe(f) })
  app.querySelectorAll('[data-scroll]').forEach(e => { const p = pos.get(e.dataset.scroll); if (p && !(moved === true && ['doc', 'page', 'start'].includes(e.dataset.scroll))) e.scrollTop = p[0]; if ('end' in e.dataset && (!p || p[1])) e.scrollTop = e.scrollHeight; under(e) })
  document.title = `Orky: ${r.v === 'new' ? 'new project' : nameHere()}`
  back()
  if (moved === true) { $('.side .on')?.scrollIntoView({ block: 'nearest' }) }
  if (moved === true && document.activeElement === document.body) { const m = $('main'); m.tabIndex = -1; m.focus({ preventScroll: true }) }
  if (moved === true && r.v === 'new') $('[data-k="title"]').focus()
}
let returnTo = null
function renderOver() {
  const over = $('#over'), d = ui.dialog, was = over.firstChild
  if (!d) { if (was) { if (was.open) was.close(); over.replaceChildren(); if (returnTo) $(`#app [data-k="${CSS.escape(returnTo)}"]`)?.focus(); returnTo = null } return }
  if (!was) returnTo = document.activeElement?.dataset?.k || null
  const back = keep(over), top = $('ul', over)?.scrollTop, el = DIALOG[d.type](d)
  if (!was && d.type !== 'look') el.classList.add('enter')
  el.addEventListener('cancel', e => { e.preventDefault(); close() }); el.addEventListener('mousedown', e => { if (e.target === el) { const b = el.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close() } })
  over.replaceChildren(el); el.showModal(); if (!was && d.type === 'link') $('[data-k="name"]', el)?.focus(); if (top) $('ul', over).scrollTop = top; back(); $('[aria-selected="true"]', el)?.scrollIntoView({ block: 'nearest' })
}

/* ---------- keys, paste, drop ---------- */
let answered = 0 // a second press of 1 must not answer the next question by accident
const typing = t => t instanceof Element && t.matches('input:not([type=checkbox]):not([type=radio]), textarea, select')
// key hints stay out of the way until you hold Option or Command
let holdT
const hold = on => { clearTimeout(holdT); on ? holdT = setTimeout(() => document.body.classList.add('keys'), 250) : document.body.classList.remove('keys') }
addEventListener('keyup', e => { if (e.key === 'Alt' || e.key === 'Meta') hold(false) }); addEventListener('blur', () => hold(false))
const CODE = { Slash: '/', BracketLeft: '[', Backslash: '\\', Space: ' ' }
const keyOf = e => (e.altKey ? CODE[e.code] || e.code.replace(/^(Key|Digit)/, '') : e.key).toLowerCase()
addEventListener('keydown', e => {
  if (e.key === 'Alt' || e.key === 'Meta') { if (!e.repeat && !typing(e.target)) hold(true); return }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!ui.dialog) openPalette(); return }
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || (ui.dialog && !/^Arrow/.test(e.key))) return
  const r = ui.route, s = r.v === 'session' && sess(r.id), pid = s ? s.project : r.v === 'project' ? r.id : null
  if (e.key === 'Escape') {
    if (typing(e.target)) { e.target.blur(); return } if (ui.side) { ui.side = false; render(); return } if (ui.confirm) { ui.confirm = null; render(); return } if (s && ui.full) { ui.full = false; render(); return }
    if (s && ui.paneOpen && narrow.matches) { ui.paneOpen = false; render(); return } if (ui.back) { goBack(); return } go(s ? homeOf(s.project) : 'start'); return
  }
  // arrows move inside a group of choices, as in any other app
  const set = e.target instanceof Element && /^Arrow/.test(e.key) && e.target.closest('[role=radiogroup], [role=tablist]')
  if (set) { const l = [...set.children], i = l.indexOf(e.target.closest('button')), n = l[(i + (/Right|Down/.test(e.key) ? 1 : l.length - 1)) % l.length]; e.preventDefault(); const key = n.dataset.k; n.click(); $(`[data-k="${CSS.escape(key)}"]`)?.focus(); return }
  if (typing(e.target)) return
  const k = keyOf(e), hit = fn => { e.preventDefault(); fn() }
  // Space still presses a control you reached with the keyboard; anywhere else it goes to the next one that waits
  if (k === ' ') { const c = e.target instanceof Element && e.target.closest('button, input, a, label'); if (c && c.matches(':focus-visible')) return; if (e.repeat) return hit(() => {}); return hit(jumpNext) }
  if (k === 'u' && $('#toast button')) return hit(() => $('#toast button').click())
  if (/^[1-3]$/.test(k)) { if (e.repeat || Date.now() - answered < 700) return; const scope = r.v === 'start' ? $('.card') : $('.centre .ask') || $('.pane') || $('.centre'); const b = scope?.querySelector(`[data-n="${k}"]`); if (b) hit(() => { answered = Date.now(); b.click() }); return }
  if (k === 'j' || k === 'k') { const root = r.v === 'start' || r.v === 'sessions' ? '.stage' : '.side', l = [...document.querySelectorAll(`#app ${root} [data-row]`)]; if (!l.length) return; let i = l.indexOf(document.activeElement); if (i < 0) i = l.findIndex(x => x.classList.contains('on')); if (i < 0) i = k === 'j' ? -1 : l.length; return hit(() => l[Math.max(0, Math.min(l.length - 1, i + (k === 'j' ? 1 : -1)))].focus()) }
  if (k === '/') return hit(() => (r.v === 'sessions' ? $('[data-k="q"]').focus() : openPalette()))
  if (k === '0') return hit(() => go('start'))
  if (k === 'n') return hit(() => go('new-project'))
  if (k === '[') return hit(toggleSide)
  if (k === 'p') return hit(openMenu)
  if (k === 'c') return hit(() => (r.v === 'start' ? $('[data-k="comp-start"]').focus() : pid && go(homeOf(pid), focusComposer)))
  if (k === 'b' && pid) return hit(() => go(homeOf(pid)))
  if (s) { if (k === 'd') return hit(() => showPane(s.id === 's1' ? 'changes' : 'read')); if (k === 't') return hit(() => (s.harness === 'Codex' ? $('[data-k="term"]').focus() : showPane('term'))); if (k === 'u') return hit(() => showPane('news')); if ((k === 's' || k === 'e') && ui.paneOpen && paneOf(s) === 'news') { const u = freshOf(s).find(x => x.id === document.activeElement?.dataset?.up) || freshOf(s)[0]; return hit(() => u && (k === 's' ? toAgent(s, u) : markSeen([u]))) } if (k === 'i') return hit(() => showPane('facts')); if (k === '\\') return hit(() => { ui.paneOpen = !ui.paneOpen; ui.full = false; render() }); if (k === 'f' && ui.paneOpen) return hit(() => { ui.full = !ui.full; render() }); if (k === 'r') return hit(() => ($('[data-k="reply"]') || $('[data-k="term"]'))?.focus()) }
  if (r.v === 'sessions') { const id = document.activeElement?.dataset?.sid; if (k === 'x' && id) return hit(() => { ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); render() }); if (k === 'e' && ui.sel.size) return hit(() => archive([...ui.sel])) }
})
const openProject = () => (ui.dialog ? null : ui.route.v === 'project' ? proj(ui.route.id) : ui.route.v === 'new' ? ui.draft : null)
addEventListener('paste', e => {
  const p = openProject(); if (!p || !e.clipboardData) return
  const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); addFiles(p, files, 'Pasted'); return }
  if (!typing(e.target)) { const t = e.clipboardData.getData('text'); if (t.trim()) { e.preventDefault(); addText(p, t) } }
})
let depth = 0
addEventListener('dragenter', e => { if (openProject()) { e.preventDefault(); depth++; $('.view')?.classList.add('dropping') } })
addEventListener('dragover', e => { if (openProject()) e.preventDefault() })
addEventListener('dragleave', () => { if (depth > 0 && --depth === 0) $('.view')?.classList.remove('dropping') })
addEventListener('drop', e => { const p = openProject(); depth = 0; $('.view')?.classList.remove('dropping'); if (!p) return; e.preventDefault(); if (e.dataTransfer.files.length) addFiles(p, e.dataTransfer.files, 'Dropped'); else { const t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text'); if (t) addText(p, t.split('\n')[0]) } })
addEventListener('resize', () => document.querySelectorAll('[data-auto]').forEach(fit))
const refit = () => document.querySelectorAll('[data-auto]').forEach(fit)
document.fonts?.ready.then(refit); document.fonts?.addEventListener?.('loadingdone', refit)

apply(location.hash || '#start')
}
