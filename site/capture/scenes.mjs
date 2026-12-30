// What each recording does, and the pages the README shows. Everything on screen comes from the demo's invented data.
const session = (id) => `/#s/${encodeURIComponent(id)}`

export const scenes = [
  {
    id: 'hero',
    async play(page, f) {
      await f.wait(2400)
      await page.keyboard.press('1')
      await f.wait(1700)
      await page.keyboard.press('1')
      await f.wait(500)
      await f.type('Yes, stop at 512 tiles', 55)
      await f.wait(400)
      await page.keyboard.press('Enter')
      await f.wait(1700)
      await page.keyboard.press('1')
      await f.wait(1700)
      await page.keyboard.press('Space')
      await f.wait(3200)
    },
  },
  {
    id: 'needs',
    async play(page, f) {
      f.step('Allow a command')
      await f.wait(2400)
      await f.poster()
      await page.keyboard.press('1')
      await f.wait(1800)
      f.step('Write an answer')
      await f.wait(1200)
      await page.keyboard.press('1')
      await f.wait(500)
      await f.type('Yes, stop at 512 tiles', 55)
      await page.keyboard.press('Enter')
      await f.wait(1600)
      f.step('Choose an answer')
      await f.wait(1400)
      await page.keyboard.press('1')
      await f.wait(1800)
      f.step('Open it when you need more')
      await page.keyboard.press('Space')
      await f.wait(3600)
    },
  },
  {
    id: 'start',
    async play(page, f) {
      f.step('Paste a link')
      await f.wait(800)
      await page.keyboard.press('n')
      await f.wait(700)
      await page.keyboard.insertText('https://github.com/tidewater-studio/lighthouse/pull/95')
      await f.wait(2400)
      f.step('Check how it starts')
      await f.wait(1200)
      await f.poster()
      await f.wait(1800)
      f.step('It is working')
      await page.keyboard.press('Enter')
      await f.wait(4200)
    },
  },
  {
    id: 'session',
    path: session('acorn::task-ACN-198'),
    async play(page, f) {
      f.step('The conversation and its helpers')
      await f.wait(1600)
      await f.poster()
      await f.wait(1800)
      f.step('What changed')
      await page.keyboard.press('d')
      await f.wait(3400)
      f.step('New comments')
      await page.keyboard.press('u')
      await f.wait(3400)
      f.step('A terminal in its folder')
      await page.keyboard.press('t')
      await f.wait(1600)
      await f.type('git status', 70)
      await page.keyboard.press('Enter')
      await f.wait(2600)
    },
  },
  {
    id: 'project',
    path: '/#p/acorn',
    async play(page, f) {
      f.step('Goal and brief')
      await f.poster()
      await f.wait(2600)
      f.step('Decisions and material')
      const sheet = page.locator('.o-stage .o-scroll').first()
      for (let i = 0; i < 45; i++) { await sheet.evaluate(e => e.scrollBy(0, 12)); await f.wait(16) }
      await f.wait(2800)
      f.step('Its settings')
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      await f.wait(3400)
    },
  },
  {
    id: 'accounts',
    path: '/#page/accounts',
    async play(page, f) {
      await f.poster()
      await f.wait(5000)
    },
  },
  {
    id: 'keyboard',
    path: session('acorn::task-ACN-214'),
    async before(page) {
      for (const id of ['acorn::task-ACN-198', 'mapmaker::task-gpx-import', 'acorn::task-ACN-214']) {
        await page.evaluate((hash) => { location.hash = hash }, session(id).slice(1))
        await page.waitForTimeout(500)
      }
    },
    async play(page, f) {
      await f.wait(1000)
      await page.keyboard.press('Meta+k')
      await f.wait(700)
      await f.type('acorn', 110)
      await f.wait(700)
      await f.poster()
      await page.keyboard.press('ArrowDown')
      await f.wait(500)
      await page.keyboard.press('Escape')
      await f.wait(900)
      for (const key of ['Meta+ArrowLeft', 'Meta+ArrowLeft', 'Meta+ArrowRight']) { await page.keyboard.press(key); await f.wait(1300) }
    },
  },
  {
    id: 'phone',
    phone: true,
    width: 390,
    height: 844,
    path: '/phone',
    async play(page, f) {
      await f.poster()
      await f.wait(2600)
      await page.getByRole('button', { name: /^ACN-214/ }).tap()
      await f.wait(2400)
      await page.getByRole('button', { name: 'Allow', exact: true }).tap()
      await f.wait(2400)
      await page.getByRole('button', { name: /^Incident timeline/ }).tap()
      await f.wait(1800)
      await page.getByRole('button', { name: 'Open', exact: true }).tap()
      await f.wait(3400)
    },
  },
]

export const shots = [
  { id: 'home' },
  { id: 'start', path: '/#p/acorn', async before(page) { await page.keyboard.press('n'); await page.keyboard.insertText('https://linear.app/example/issue/ACN-231/show-the-seller-on-each-line'); await page.waitForTimeout(900) } },
  { id: 'session', path: session('acorn::task-ACN-198') },
  { id: 'changes', path: session('acorn::task-ACN-198'), async before(page) { await page.keyboard.press('d'); await page.waitForTimeout(1200) } },
  { id: 'project', path: '/#p/acorn' },
  { id: 'accounts', path: '/#page/accounts' },
  { id: 'search', async before(page) { await page.keyboard.press('Meta+k'); await page.waitForTimeout(300); await page.keyboard.type('acorn'); await page.waitForTimeout(300) } },
  { id: 'phone', phone: true, width: 390, height: 844, path: '/phone' },
]
