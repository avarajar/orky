#!/usr/bin/env node
// Builds Orky.app for this Mac: main process in one file (core inlined), the console,
// bundled modules (v1 ones with package.json and dist) and node-pty, packaged with @electron/packager and signed with the certificate from signing-cert.mjs, or ad hoc without it (no Apple account).
//   pnpm app            → out/Orky-darwin-<arch>/Orky.app
//   pnpm app:install    → also copies it to ~/Applications
//   --dmg               → also makes out/Orky-mac-<arch>.dmg, to drag it to Applications

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'
import { packager } from '@electron/packager'
import { CERT_NAME, codesignArgs, signingIdentity } from './signing.mjs'

const root = join(import.meta.dirname, '..')
const repo = join(root, '..', '..')
const out = join(root, 'out')
const stage = join(out, 'stage')
const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
const install = process.argv.includes('--install')
const dmg = process.argv.includes('--dmg')

const require = createRequire(import.meta.url)
const electronVersion = JSON.parse(readFileSync(require.resolve('electron/package.json'), 'utf-8')).version
const { version } = JSON.parse(readFileSync(join(repo, 'packages', 'platform', 'package.json'), 'utf-8'))

execFileSync('pnpm', ['build'], { cwd: repo, stdio: 'inherit' })

rmSync(out, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })

// electron is the runtime; node-pty is native and is copied as is
await build({
  entryPoints: [join(root, 'src', 'main.ts')],
  outfile: join(stage, 'main.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron', 'node-pty'],
  // CommonJS dependencies inlined into an ES module still call require()
  banner: { js: "import { createRequire as __forgeRequire } from 'node:module'; const require = __forgeRequire(import.meta.url);" },
  logLevel: 'warning',
})
writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: 'forge', productName: 'Orky', version, type: 'module', main: 'main.js' }, null, 2))
console.log('Bundled the main process into main.js')

const consoleDist = join(repo, 'packages', 'console', 'dist')
if (!existsSync(join(consoleDist, 'index.html'))) throw new Error('the console build left no packages/console/dist')
cpSync(consoleDist, join(stage, 'console'), { recursive: true })

// legacy modules ship only the manifest, as the npm package does: the server runs their actions, the console carries the panels
const { BUNDLED_MODULES, BUNDLED_V1_MODULES } = await import(join(repo, 'packages', 'core', 'dist', 'modules.js'))
for (const name of BUNDLED_MODULES) {
  cpSync(join(repo, 'modules', name, 'forge-module.json'), join(stage, 'modules', name, 'forge-module.json'))
}
// v1 modules run in the main process, so they carry their package.json and build
for (const name of BUNDLED_V1_MODULES) {
  const from = join(repo, 'modules', name)
  if (!existsSync(join(from, 'dist'))) throw new Error(`${name} has no dist: build it first`)
  for (const entry of ['forge-module.json', 'package.json', 'dist']) cpSync(join(from, entry), join(stage, 'modules', name, entry), { recursive: true })
}

// node-pty loads its prebuilt N-API binary from prebuilds/<platform>-<arch>; nothing else is needed at runtime
const coreRequire = createRequire(join(repo, 'packages', 'core', 'package.json'))
const ptyDir = realpathSync(dirname(coreRequire.resolve('node-pty/package.json')))
const ptyOut = join(stage, 'node_modules', 'node-pty')
for (const entry of ['package.json', 'LICENSE', 'lib', `prebuilds/darwin-${arch}`]) {
  cpSync(join(ptyDir, entry), join(ptyOut, entry), { recursive: true })
}

// CW, at the commit the npm package pins; the app installs it when it starts
execFileSync(process.execPath, [join(repo, 'packages', 'platform', 'scripts', 'bundle-cw.mjs')], { stdio: 'inherit' })
cpSync(join(repo, 'packages', 'platform', 'cw'), join(stage, 'cw'), { recursive: true })
console.log('Copied the console, modules, node-pty and CW')

const [appDir] = await packager({
  dir: stage,
  out,
  name: 'Orky',
  executableName: 'Orky',
  appBundleId: 'dev.forge.desktop',
  appVersion: version,
  appCategoryType: 'public.app-category.developer-tools',
  // macOS refuses the microphone to an app that does not say why it wants it
  extendInfo: { NSMicrophoneUsageDescription: 'Orky records your voice to dictate into sessions; Whisper transcribes it on this Mac.' },
  icon: join(root, 'build', 'icon.icns'),
  platform: 'darwin',
  arch,
  electronVersion,
  asar: false,
  prune: false,
  overwrite: true,
  quiet: true,
})
const appPath = join(appDir, 'Orky.app')

// Apple Silicon refuses to run unsigned code. With the certificate from signing-cert.mjs macOS keeps the app's
// privacy grants from one version to the next; without it the signature is ad hoc, and every build asks again
const signer = signingIdentity()
execFileSync('codesign', codesignArgs(appPath, signer), { stdio: 'inherit' })
console.log(`Built ${appPath} (${signer ? `signed with ${CERT_NAME}` : `signed ad hoc: run pnpm signing-cert so macOS stops asking for permissions after each update`})`)

if (dmg) {
  const folder = join(out, 'dmg')
  mkdirSync(folder)
  execFileSync('ditto', [appPath, join(folder, 'Orky.app')])
  symlinkSync('/Applications', join(folder, 'Applications'))
  // the same name in every version, so a link to the latest release always finds it
  const image = join(out, `Orky-mac-${arch}.dmg`)
  execFileSync('hdiutil', ['create', '-volname', 'Orky', '-srcfolder', folder, '-fs', 'HFS+', '-format', 'UDZO', '-ov', image], { stdio: 'inherit' })
  rmSync(folder, { recursive: true, force: true })
  console.log(`Made ${image}`)
}

if (install) {
  const target = join(homedir(), 'Applications', 'Orky.app')
  mkdirSync(dirname(target), { recursive: true })
  rmSync(target, { recursive: true, force: true })
  // the app was called Forge before; same bundle id and signature, so one copy is enough
  rmSync(join(homedir(), 'Applications', 'Forge.app'), { recursive: true, force: true })
  execFileSync('ditto', [appPath, target])
  console.log(`Installed ${target}`)
}
