import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4636, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const p = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(5000)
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
    window.calls = 0
    window.go = {
      main: {
        App: {
          SystemLanguage: async () => 'de-DE',
          Version: async () => '1.1.0',
          CheckForUpdates: async () => {
            window.calls++
            return 'v1.10.0'
          },
          InstallUpdate: async (tag) => {
            window.attempt = tag
            throw new Error('test failure')
          },
          Start: async () => {
            h.status({ State: 'ready' })
            h.logs({ State: 'ready' })
            h.mode('Regular')
            h.quests([])
            h.history([])
            h.logRaids([])
            h.idle()
          },
        },
      },
    }
  })
  await p.goto(server.resolvedUrls.local[0])
  const prompt = p.locator('.updatePrompt')
  await prompt.waitFor()
  assert.equal(await p.locator('html').getAttribute('lang'), 'en')
  assert.equal(await p.evaluate(() => window.calls), 1)
  assert.equal(await p.evaluate(() => window.attempt), undefined)
  await p.evaluate(() =>
    window.handlers.raid({
      Map: 'customs',
      Mode: 'Regular',
      Start: Date.now(),
      Side: 'pmc',
      Points: [],
    }),
  )
  await prompt.waitFor({ state: 'detached' })
  const settings = () => p.getByTitle('Settings and screenshots').click()
  await settings()
  assert.equal(await p.locator('.language select').isDisabled(), true)
  assert.equal(await p.locator('.updateSettings .action').isDisabled(), true)
  await settings()
  await p.evaluate(() => window.handlers.idle())
  await prompt.waitFor()
  await p.getByTitle('Remind me later').click()
  await settings()
  await p.getByText('Check for updates', { exact: true }).click()
  assert.equal(await p.evaluate(() => window.calls), 2)
  await p.locator('.updateSettings .action').click()
  await p.locator('.updateSettings [role=alert]').waitFor()
  assert.equal(await p.evaluate(() => window.attempt), 'v1.10.0')
  await p.locator('.updateSettings input').uncheck()
  await p.locator('.language select').selectOption('ru')
  await p.getByTitle('Настройки и снимки').click()
  assert.equal(await p.locator('html').getAttribute('lang'), 'ru')
  assert.equal(await p.evaluate(() => window.calls), 0)
  await p.locator('.language select').selectOption('system')
  await p.getByTitle('Settings and screenshots').waitFor()
  assert.equal(await p.locator('html').getAttribute('lang'), 'en')
  assert.deepEqual(errors, [])
  console.log('Language fallback, manual override, scheduled checks, opt-out and raid protection passed')
} finally {
  await browser?.close()
  await server.close()
}
