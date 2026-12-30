#!/usr/bin/env node
// Records the built console over the demo server: node capture.mjs [--only=hero,start] [--theme=dark] [--shots] [--at-once=3]
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { scenes, shots } from './scenes.mjs'

const root = resolve(import.meta.dirname, '../..')
const arg = (name) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]
const only = arg('only')?.split(',')
const themes = arg('theme') ? [arg('theme')] : ['dark', 'light']
const dist = resolve(arg('dist') ?? join(root, 'packages/console/dist'))
const stills = process.argv.includes('--shots')
const out = resolve(arg('out') ?? (stills ? join(root, 'docs/screenshots') : join(import.meta.dirname, '../videos')))
mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise(done => setTimeout(done, ms))

// a fresh demo per scene, since everything it keeps is in memory
const freePort = () => new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)) })
})
async function demo() {
  const at = await freePort()
  const child = spawn(process.execPath, [join(root, 'packages/console/scripts/demo/server.mjs'), '--dist', dist, '--port', String(at), '--calm'], { stdio: ['ignore', 'ignore', 'inherit'] })
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('The demo server stopped')
    if (await fetch(`http://127.0.0.1:${at}/api/health`).then(r => r.ok, () => false)) return { url: `http://127.0.0.1:${at}`, stop: () => child.kill() }
    await wait(50)
  }
  child.kill()
  throw new Error('The demo server did not answer')
}

// the console gives colours out by age; fixed ones keep every recording alike
const HUES = { mapmaker: 1, acorn: 2, lighthouse: 3, tidepool: 4, 'No project': 5 }

async function open(browser, scene, theme) {
  const site = await demo()
  const { width = 1440, height = 900 } = scene
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: theme, isMobile: Boolean(scene.phone), hasTouch: Boolean(scene.phone), locale: 'en-US', timezoneId: 'America/New_York' })
  await context.addInitScript(({ theme, hues }) => {
    localStorage.setItem('forge-theme', theme)
    // the opening would hide the first seconds
    sessionStorage.setItem('orky.intro', '1')
    if (!localStorage.getItem('orky.hues')) localStorage.setItem('orky.hues', JSON.stringify(hues))
  }, { theme, hues: HUES })
  const page = await context.newPage()
  page.on('pageerror', e => { throw new Error(`${scene.id}: ${e.message}`) })
  await page.goto(`${site.url}${scene.path ?? '/'}`)
  await page.waitForLoadState('networkidle').catch(() => {})
  await wait(600)
  await scene.before?.(page)
  return { page, close: async () => { await context.close(); site.stop() } }
}

const ffmpeg = (args) => {
  const run = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
  if (run.status !== 0) throw new Error('ffmpeg failed')
}

async function record(browser, scene, theme) {
  const { page, close } = await open(browser, scene, theme)
  const dir = mkdtempSync(join(tmpdir(), 'orky-capture-'))
  const frames = []
  const steps = []
  const { width = 1440, height = 900 } = scene
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(dir, `${String(frames.length).padStart(5, '0')}.jpg`)
    writeFileSync(file, Buffer.from(data, 'base64'))
    frames.push({ file, at: metadata.timestamp * 1000 })
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  const poster = join(out, `${scene.id}-${theme}.jpg`)
  try {
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: width * 2, maxHeight: height * 2, everyNthFrame: 1 })
    await wait(200)
    let posted = !scene.play.toString().includes('poster')
    if (posted) await page.screenshot({ path: poster, type: 'jpeg', quality: 86 })
    // a still page sends no frame, so the first one is a screenshot
    const first = join(dir, 'first.jpg')
    await page.screenshot({ path: first, type: 'jpeg', quality: 95 })
    const start = Date.now()
    const film = {
      wait,
      step: (label) => steps.push({ label, start: Number(((Date.now() - start) / 1000).toFixed(2)) }),
      poster: async () => { posted = true; await page.screenshot({ path: poster, type: 'jpeg', quality: 86 }) },
      type: async (text, delay = 45) => { for (const c of text) { await page.keyboard.type(c); await wait(delay) } },
    }
    await scene.play(page, film)
    if (!posted) await film.poster()
    await cdp.send('Page.stopScreencast')
    const end = Date.now()
    // Chrome sends a frame only when something moves, so each one lasts until the next
    const kept = [{ file: first, at: start }, ...frames.filter(f => f.at > start)]
    const list = kept.map((f, i) => `file '${f.file}'\nduration ${(((kept[i + 1]?.at ?? end) - f.at) / 1000).toFixed(4)}`).join('\n')
    writeFileSync(join(dir, 'list.txt'), `${list}\nfile '${kept.at(-1).file}'\n`)
    const w = scene.phone ? width * 2 : 1920
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', `fps=30,scale=${w}:-2:flags=lanczos,tpad=stop_mode=clone:stop_duration=30,format=yuv420p`, '-t', String((end - start) / 1000), '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-movflags', '+faststart', '-an', join(out, `${scene.id}-${theme}.mp4`)])
    const duration = Number(((end - start) / 1000).toFixed(2))
    console.log(`${scene.id} ${theme}: ${duration} s, ${frames.length} frames`)
    return { duration, width, height, steps }
  } finally {
    await close()
    rmSync(dir, { recursive: true, force: true })
  }
}

async function shoot(browser, shot, theme) {
  const { page, close } = await open(browser, shot, theme)
  try {
    await page.screenshot({ path: join(out, `${shot.id}-${theme}.png`), scale: shot.phone ? 'device' : 'css' })
    console.log(`${shot.id} ${theme}`)
  } finally {
    await close()
  }
}

if (!existsSync(join(dist, 'index.html'))) throw new Error('Build the console first: pnpm build')
const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL })
const chosen = (stills ? shots : scenes).filter(s => !only || only.includes(s.id))
const videos = {}
try {
  const jobs = chosen.flatMap(s => themes.map(theme => [s, theme]))
  await Promise.all(Array.from({ length: Number(arg('at-once') ?? (stills ? 4 : 1)) }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [s, theme] = job
      if (stills) await shoot(browser, s, theme)
      else videos[s.id] = await record(browser, s, theme)
    }
  }))
} finally {
  await browser.close()
}
if (!stills) {
  const file = join(out, 'manifest.json')
  const was = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).videos : {}
  const all = { ...was, ...videos }
  writeFileSync(file, `${JSON.stringify({ videos: Object.fromEntries(scenes.filter(s => all[s.id]).map(s => [s.id, all[s.id]])) }, null, 2)}\n`)
}
