import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
await mkdir('.work', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4637, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const p = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 1040 } })
  p.setDefaultTimeout(4500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.addInitScript(() => {
    const h = (window.handlers = {})
    window.runtime = {
      EventsOn: (k, f) => {
        h[k] = f
        return () => {}
      },
    }
    window.go = {
      main: {
        App: {
          Version: async () => '1.2.1',
          CheckForUpdates: async () => '',
          SetCleanup: async (mode) => {
            if (window.failSave) throw Error('test failure')
            localStorage.setItem('testMode', mode)
          },
          Start: async () => {
            h.status({ State: 'ready' })
            h.logs({ State: 'ready' })
            h.mode('Regular')
            h.quests([])
            h.history([])
            h.logRaids([])
            h.idle()
            h.autoInsert(false)
            h.cleanup(localStorage.getItem('testMode') || 'on')
            h.shotBinding({
              Known: true,
              Keys: ['Print Screen', 'Insert'],
              PrintScreen: true,
              Preferred: 'Insert',
              Insert: true,
            })
          },
        },
      },
    }
  })
  await p.goto(server.resolvedUrls.local[0])
  const open = () => p.getByTitle('Settings and screenshots').click()
  const key = p.locator('.instruction kbd')
  await p.locator('.toast').filter({ hasText: 'Windows Snipping Tool' }).waitFor()
  assert.equal(await key.textContent(), 'Insert')
  await open()
  const fallback = p.locator('.defaultOutcome select')
  assert.equal(await fallback.inputValue(), 'Killed')
  assert.equal(await fallback.locator('option:checked').innerText(), 'Killed')
  const info = p.locator('.shotBinding')
  assert.deepEqual(await info.locator('kbd').allTextContents(), ['Print Screen', 'Insert'])
  assert.match(await info.innerText(), /Use Insert/)
  const permanent = p.locator('.permanent')
  const recycle = p.locator('.cleanup')
  const insert = p.getByRole('switch', { name: 'Automatic Insert' })
  assert.equal(await insert.isEnabled(), true)
  await permanent.click()
  await p.locator('.deleteConfirm').waitFor()
  assert.equal(await recycle.getAttribute('aria-checked'), 'true')
  await p.locator('.settings').screenshot({ path: '.work/shots-settings.png' })
  const enable = p.getByRole('button', { name: 'Enable deletion' })
  await p.evaluate(() => (window.failSave = true))
  await enable.click()
  await p.locator('.shotCleanup [role="alert"]').waitFor()
  assert.equal(await recycle.getAttribute('aria-checked'), 'true')
  await p.evaluate(() => (window.failSave = false))
  await permanent.click()
  await enable.click()
  await p.locator('.permanent[aria-checked=true]').waitFor()
  await p.reload()
  await open()
  await p.locator('.permanent[aria-checked=true]').waitFor()
  assert.equal(await recycle.getAttribute('aria-checked'), 'false')
  await recycle.click()
  await p.locator('.cleanup[aria-checked=true]').waitFor()
  assert.equal(await permanent.getAttribute('aria-checked'), 'false')
  const bind = (value) => p.evaluate((v) => window.handlers.shotBinding(v), value)
  await bind({ Known: true, Keys: ['Print Screen'], Preferred: 'Print Screen', PrintScreen: true })
  await info.getByText(/Bind another key/).waitFor()
  assert.equal(await insert.isDisabled(), true)
  await bind({ Known: true, Keys: ['F10'], Preferred: 'F10' })
  await info.getByText('F10').waitFor()
  assert.equal(await info.locator('.printWarning').count(), 0)
  assert.equal(await key.textContent(), 'F10')
  await bind({ Known: true, Keys: [] })
  await info.getByText(/No key assigned/).waitFor()
  await bind({ Known: false })
  await info.getByText(/Could not read Control.ini/).waitFor()
  await p.setViewportSize({ width: 850, height: 540 })
  await bind({
    Known: true,
    Keys: ['Print Screen', 'Left Ctrl + F10'],
    PrintScreen: true,
    Preferred: 'Left Ctrl + F10',
  })
  await info.getByText(/Use Left Ctrl/).waitFor()
  await permanent.click()
  assert.ok(await p.locator('.settings').evaluate((el) => el.scrollWidth === el.clientWidth))
  await p.getByRole('button', { name: 'Cancel' }).click()
  assert.deepEqual(errors, [])
  console.log(
    'EFT shortcuts, Print Screen warnings, confirmation, save failure, persistence and small window passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
