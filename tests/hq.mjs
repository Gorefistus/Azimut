import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { dashboard } from '../src/hq.mjs'
import { questsFor } from '../src/journal.mjs'
await mkdir('.work', { recursive: true })
const now = Date.now()
const example = {
  Start: now - 120000,
  End: now - 30000,
  Mode: 'PvpSeason',
  Map: 'customs',
  Side: 'pmc',
  Points: [
    { X: 1, Z: 3, Y: 0 },
    { X: 20, Y: 0, Z: 10 },
  ],
}
const data =
  process.env.AZIMUT_HQ_PREVIEW === '1'
    ? JSON.parse(await readFile('.work/hq-preview.json', 'utf8'))
    : {
        mode: 'PvpSeason',
        history: [example],
        logRaids: [],
        quests: [{ Mode: 'PvpSeason', ID: '5936da9e86f7742d65037edf', Status: 'active', At: now }],
      }
const server = await preview({ preview: { host: '127.0.0.1', port: 4598 } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const p = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1440, height: 900 } })
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.setDefaultTimeout(4500)
  await p.addInitScript((data) => {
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
            h.status({ State: 'ready' })
            h.logs({ State: 'ready' })
            h.mode(data.mode)
            if (data.seasonStart) h.seasonStart(data.seasonStart)
            h.quests(data.quests)
            h.history(data.history)
            h.logRaids(data.logRaids)
            h.idle()
          },
        },
      },
    }
  }, data)
  await p.goto(server.resolvedUrls.local[0])
  const hq = p.locator('.headquarters')
  const heat = p.locator('.heatPreview img.heatOverlay')
  await heat.waitFor()
  assert.ok(
    await heat.evaluate(
      (img) =>
        Number(getComputedStyle(img).zIndex) >
        Number(getComputedStyle(img.parentElement.querySelector('.terrain')).zIndex),
    ),
  )
  const stats = dashboard(
    data.history,
    data.logRaids,
    {},
    data.mode,
    'today',
    new Date().setHours(0, 0, 0, 0),
  )
  assert.equal(await p.locator('.hqStat strong').first().textContent(), String(stats.runs.length))
  for (const [width, height] of [
    [1440, 900],
    [850, 540],
    [1366, 768],
  ]) {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(300)
    await p.screenshot({ path: '.work/hq-' + width + '.png' })
    assert.ok(await hq.evaluate((el) => el.scrollWidth === el.clientWidth))
  }
  await hq.getByText('Всё время', { exact: true }).click()
  assert.ok(Number(await p.locator('.hqStat strong').first().textContent()) >= stats.runs.length)
  await hq.getByText('Сегодня', { exact: true }).click()
  await p.locator('.hqRun').first().click()
  await p.locator('.report').waitFor()
  await p.getByTitle('Закрыть итоги').click()
  const options = await p.locator('.heatPreview select option').allTextContents()
  if (options.includes('Таможня')) await p.locator('.heatPreview select').selectOption('customs')
  await p.getByTitle('Развернуть тепловую карту').click()
  await p.locator('.canvas>.map img.heatOverlay').waitFor()
  await p.waitForTimeout(350)
  await p.screenshot({ path: '.work/hq-heat.png' })
  await p.getByTitle('Скрыть тепловую карту').click()
  await p.locator('.canvas>.map img.heatOverlay').waitFor({ state: 'detached' })
  await p.getByText('Слои', { exact: true }).click()
  await p.locator('.layerBox').getByText('Тепловая карта', { exact: true }).click()
  await p.locator('.heatPanel').waitFor()
  await p.getByTitle('Штаб', { exact: true }).click()
  const best = p.locator('.hqRanks button').first()
  const count = Number(await best.locator('span').textContent())
  await best.click()
  await p.locator('.planFocus').waitFor()
  assert.equal(await p.locator('.questRow.active').count(), count)
  await p.screenshot({ path: '.work/hq-quest.png' })
  await p.getByTitle('Штаб', { exact: true }).click()
  await p.evaluate((run) => {
    window.handlers.history([run])
    window.handlers.logRaids([])
    window.handlers.mode(run.Mode)
  }, example)
  await p.locator('.hqRun').first().click()
  await p.locator('.report select').selectOption('Killed')
  await p.getByTitle('Закрыть итоги').click()
  await hq.getByText('Гибели', { exact: true }).click()
  await heat.waitFor()
  assert.equal(await p.locator('.hqStat strong').nth(1).textContent(), '0%')
  await p.evaluate((r) => window.handlers.raid(r), { ...example, End: 0, Points: [] })
  await hq.waitFor({ state: 'detached' })
  await p.evaluate((r) => window.handlers.raidEnd(r), example)
  await p.locator('.report').waitFor()
  await p.getByText('В штаб', { exact: true }).click()
  await hq.waitFor()
  const catalog = questsFor({}, 'customs')
  const active = ['Мелочь, а приятно', 'Устойчивый сигнал', 'Проверка на вшивость'].map(
    (title) => ({
      ID: catalog.find((q) => q.title === title).id,
      Mode: example.Mode,
      At: Date.now(),
      Status: 'active',
    }),
  )
  await p.evaluate((q) => window.handlers.quests(q), active)
  const marker = hq.locator('[data-map="woods"] .hqItem').filter({ hasText: 'MS2000' })
  const key = hq.locator('[data-map="customs"] .hqKey').filter({ hasText: 'Ключ от спецтехники' })
  await marker.click()
  await key.click()
  assert.equal(await marker.getAttribute('aria-pressed'), 'true')
  assert.equal(await key.getAttribute('aria-pressed'), 'true')
  const woods = hq.locator('[data-map="woods"]')
  const customs = hq.locator('[data-map="customs"]')
  await marker.click({ button: 'right' })
  assert.match(await marker.innerText(), /×3/)
  assert.equal(await marker.getAttribute('aria-pressed'), 'true')
  await marker.click({ button: 'right' })
  assert.match(await marker.innerText(), /×2/)
  await woods.getByRole('button', { name: 'Отменить' }).click()
  assert.match(await marker.innerText(), /×3/)
  await marker.click({ button: 'right', modifiers: ['Shift'] })
  assert.equal(await marker.count(), 0)
  await woods.getByRole('button', { name: 'Отменить' }).click()
  assert.match(await marker.innerText(), /×3/)
  assert.equal(await marker.getAttribute('aria-pressed'), 'true')
  await marker.click({ button: 'right', modifiers: ['Shift'] })
  await key.click({ button: 'right' })
  await p.reload()
  await hq.waitFor()
  await p.evaluate((q) => window.handlers.quests(q), active)
  await woods.getByText('Скрытые · 1').click()
  await customs.getByText('Скрытые · 1').click()
  assert.equal(await marker.count(), 0)
  assert.equal(await key.count(), 0)
  assert.equal(await hq.locator('.quickRestore').count(), 0)
  await hq.locator('.hqPlans').screenshot({ path: '.work/hq-restore.png' })
  await woods.locator('.restoreSupply').filter({ hasText: 'MS2000' }).click()
  assert.match(await marker.innerText(), /×4/)
  assert.equal(await marker.getAttribute('aria-pressed'), 'true')
  await p.getByTitle('Открыть карту').click()
  await p.getByTitle('Задания', { exact: true }).click()
  const panel = p.locator('.questPanel')
  for (const [tab, title] of [
    ['Предметы', 'MS2000'],
    ['Ключи', 'Ключ от спецтехники'],
  ]) {
    await panel.getByRole('button', { name: tab, exact: true }).click()
    await panel.locator('.kitMap select').selectOption('all')
    if (tab === 'Ключи') {
      await panel.getByText('Скрытые · 1').click()
      await panel.locator('.restoreSupply').filter({ hasText: title }).click()
    }
    const tick = panel.locator('.kitRow').filter({ hasText: title }).locator('.kitTick')
    assert.equal(await tick.getAttribute('aria-checked'), 'true')
    await tick.click()
  }
  await p.getByTitle('Штаб', { exact: true }).click()
  assert.equal(await marker.getAttribute('aria-pressed'), 'false')
  assert.equal(await key.getAttribute('aria-pressed'), 'false')
  assert.deepEqual(errors, [])
  console.log('HQ navigation, heat, quest planning, reports passed')
} finally {
  await browser?.close()
  server.httpServer.close()
}
