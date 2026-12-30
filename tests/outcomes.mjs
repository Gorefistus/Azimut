import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4638, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const p = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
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
          Start: async () => {
            h.firstRun(Number(localStorage.getItem('mockFirstRun') || 0))
            h.status({ State: 'ready' })
            h.logs({ State: 'ready' })
            h.mode('Regular')
            h.quests([])
            h.history(JSON.parse(localStorage.getItem('mockRoutes') || '[]'))
            h.logRaids([])
            h.idle()
          },
        },
      },
    }
  })
  await p.goto(server.resolvedUrls.local[0])
  const settings = () => p.getByTitle('Настройки и снимки').click()
  const field = p.locator('.defaultOutcome select')
  const report = p.locator('.report .outcome')
  const close = () => p.getByTitle('Закрыть итоги').click()
  const now = Date.now()
  const finish = async (index, withRoute = true) => {
    const run = {
      Mode: 'Regular',
      Map: 'customs',
      Start: now - 600000 + index * 100000,
      End: now - 550000 + index * 100000,
      Points: withRoute ? [{ X: 10, Z: 10, Y: 0 }] : [],
    }
    await p.evaluate((run) => {
      const h = window.handlers
      h.raid({ ...run, End: 0, Points: [] })
      const past = JSON.parse(localStorage.getItem('mockRoutes') || '[]')
      if (run.Points.length) past.unshift(run)
      localStorage.setItem('mockRoutes', JSON.stringify(past))
      h.logRaids([run])
      h.raidEnd(run)
      h.history(past)
    }, run)
    await report.waitFor()
    return run
  }
  await settings()
  assert.equal(await field.inputValue(), 'Killed')
  assert.equal(await field.locator('option').count(), 8)
  await p.locator('.settings').screenshot({ path: '.work/outcome-setting.png' })
  await settings()
  const first = await finish(1)
  await p.locator('.report .outcome.Killed').waitFor()
  assert.equal(await report.locator('small').innerText(), 'По умолчанию')
  await close()
  await p.locator('.hqRun .outcome.Killed').filter({ hasText: '*' }).waitFor()
  await settings()
  await field.selectOption('Survived')
  await settings()
  await finish(2, false)
  await p.locator('.report .outcome.Survived').waitFor()
  assert.equal(await report.locator('small').innerText(), 'По умолчанию')
  await close()
  await p.reload()
  await settings()
  assert.equal(await field.inputValue(), 'Survived')
  await settings()
  await p.locator('.hqRun .outcome.Killed').first().click()
  await p.locator('.report .outcome.Killed').waitFor()
  await report.locator('select').selectOption('Runner')
  await p.evaluate((run) => window.handlers.logRaids([{ ...run, Outcome: 'Survived' }]), first)
  assert.equal(await report.locator('small').innerText(), 'Вручную')
  await report.locator('select').selectOption('')
  await p.locator('.report .outcome.Survived').waitFor()
  assert.equal(await report.locator('small').innerText(), 'Подтверждено игрой')
  await close()
  await settings()
  await field.selectOption('')
  await settings()
  await finish(3)
  assert.equal(await report.locator('small').innerText(), 'Нет записи в логе')
  await close()
  await p.evaluate(() => localStorage.setItem('mockFirstRun', String(Date.now())))
  await p.reload()
  await settings()
  const hide = p.getByRole('switch', { name: 'Скрывать рейды до первого запуска' })
  assert.equal(await hide.getAttribute('aria-checked'), 'true')
  assert.equal(await p.locator('.hqRun').count(), 0)
  await hide.click()
  await settings()
  await p.locator('.hqRun').first().waitFor()
  await p.reload()
  await settings()
  assert.equal(await hide.getAttribute('aria-checked'), 'false')
  await hide.click()
  await settings()
  await p.getByTitle('История рейдов').click()
  assert.equal(await p.locator('.historyRow').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Default outcomes, no-route raids, history, persistence, manual and delayed results passed',
  )
} finally {
  await browser?.close()
  await server.close()
}
