import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { bundled } from '../src/quest-data/bundled.mjs'
const { catalog, kit } = bundled('PvpSeason', 'ru')
const required = catalog.filter((q) => kit[q.id]?.kappa)
const collector = Object.values(kit).find((q) => q.collector)
await mkdir('.work', { recursive: true })
const data =
  process.env.AZIMUT_HQ_PREVIEW === '1'
    ? JSON.parse(await readFile('.work/hq-preview.json', 'utf8'))
    : { quests: [], mode: 'PvpSeason' }
const event = (title) => ({
  Mode: 'PvpSeason',
  ID: catalog.find((q) => q.title === title).id,
  At: Date.now(),
  Status: 'active',
})
const watch = event('Проверка на вшивость')
const server = await preview({ preview: { host: '127.0.0.1', port: 4599 } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const p = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1366, height: 768 } })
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
            h.mode('PvpSeason')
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
  const journal = () => p.getByTitle('Задания', { exact: true }).click()
  const panel = p.locator('.questPanel')
  const tab = (name) => panel.getByRole('button', { name, exact: true }).click()
  const snap = async (name) => {
    await p.waitForTimeout(100)
    await p.screenshot({ path: '.work/kit-' + name + '.png' })
  }
  await p.goto(server.resolvedUrls.local[0])
  await p.getByTitle('Открыть карту').click()
  await journal()
  await tab('Каппа')
  assert.ok(required.length > 0)
  assert.equal(await panel.locator('.questRow').count(), required.length)
  await snap('kappa')
  const prog = panel.locator('progress')
  const n = await prog.evaluate((e) => e.value)
  await panel.locator('.questRow:not(.done) select').first().selectOption('done')
  assert.equal(await prog.evaluate((e) => e.value), n + 1)
  await tab('Вещи коллекционера')
  assert.equal(
    await panel.locator('.kitTick').count(),
    new Set(collector.needs.map((n) => n.code)).size,
  )
  await panel.locator('.kitTick').first().click()
  await snap('collector')
  await p.setViewportSize({ width: 850, height: 540 })
  await snap('small')
  assert.ok(await panel.locator('.kitRows').evaluate((el) => el.clientHeight >= 80))
  await p.setViewportSize({ width: 1366, height: 768 })
  await tab('Предметы')
  const activateSupplies = () =>
    p.evaluate(
      (q) => window.handlers.quests(q),
      ['Мелочь, а приятно', 'Устойчивый сигнал', 'Благодарность', 'Санэпиднадзор. Часть 2'].map(
        event,
      ),
    )
  await activateSupplies()
  await panel.locator('.kitMap select').selectOption('woods')
  assert.match(await panel.locator('.kitRow').filter({ hasText: 'MS2000' }).innerText(), /0 \/ 4/)
  await snap('items')
  await panel.locator('.kitMap select').selectOption('all')
  await panel.locator('input').fill('Газоанализатор')
  assert.equal(await panel.locator('.kitRow').count(), 0)
  await panel.locator('input').fill('MS2000')
  await panel.getByTitle('Добавить').first().click()
  await p.reload()
  await p.getByTitle('Открыть карту').click()
  await journal()
  await tab('Каппа')
  await tab('Вещи коллекционера')
  assert.equal(await panel.locator('.kitTick').first().getAttribute('aria-checked'), 'true')
  await activateSupplies()
  await tab('Предметы')
  await panel.locator('.kitMap select').selectOption('woods')
  await panel.locator('input').fill('MS2000')
  assert.match(await panel.locator('.kitCount').first().innerText(), /1 \/ /)
  await panel.locator('.kitRow').first().click({ button: 'right' })
  assert.match(await panel.locator('.kitCount').first().innerText(), /1 \/ 3/)
  await panel
    .locator('.kitRow')
    .first()
    .click({ button: 'right', modifiers: ['Shift'] })
  assert.equal(await panel.locator('.kitRow').count(), 0)
  await panel.getByText('Скрытые · 1').click()
  await panel.locator('.restoreSupply').filter({ hasText: 'MS2000' }).click()
  assert.match(await panel.locator('.kitCount').first().innerText(), /1 \/ 4/)
  await tab('Журнал')
  const markerQuest = panel.locator('.questRow').filter({ hasText: 'Мелочь, а приятно' })
  await markerQuest.locator('.qTitle').click()
  const markerIds = kit[event('Мелочь, а приятно').ID].needs
    .filter((n) => n.kind === 'mark')
    .map((n) => n.objectiveId)
  const markRows = catalog
    .find((q) => q.title === 'Мелочь, а приятно')
    .objectives.map((o, i) => ({ o, i }))
    .filter(({ o }) => markerIds.includes(o.id))
  assert.equal(markRows.length, 3)
  for (const { i } of markRows.slice(0, 2))
    await markerQuest.locator('.objectiveCheck').nth(i).click()
  assert.equal(await markerQuest.locator('.objectiveRow.complete').count(), 2)
  await snap('progress')
  await p.reload()
  await p.getByTitle('Открыть карту').click()
  await journal()
  await markerQuest.locator('.qTitle').click()
  assert.equal(await markerQuest.locator('.objectiveRow.complete').count(), 2)
  await tab('Предметы')
  await panel.locator('.kitMap select').selectOption('woods')
  assert.match(await panel.locator('.kitRow').filter({ hasText: 'MS2000' }).innerText(), /0 \/ 2/)
  await p.evaluate((q) => window.handlers.quests([q]), event('Прикормка'))
  await tab('Журнал')
  const chains = panel.locator('.questRow').filter({ hasText: 'Прикормка' })
  await chains.locator('.qTitle').click()
  const customs = chains
    .locator('.objectiveRow')
    .filter({ has: p.locator('button:has(svg.lucide-flag)') })
  const amount = customs.locator('input')
  await amount.fill('2')
  await amount.press('Enter')
  assert.equal(await amount.inputValue(), '2')
  await customs.getByRole('button', { name: 'Точка 1' }).click()
  const onMap = p.locator('.questPopup .objectiveProgress')
  assert.equal(await onMap.locator('input').inputValue(), '2')
  await onMap.getByRole('button', { name: /Уменьшить прогресс/ }).click()
  assert.equal(await onMap.locator('input').inputValue(), '1')
  await onMap.getByRole('button', { name: /Увеличить прогресс/ }).click()
  assert.equal(await onMap.locator('input').inputValue(), '2')
  await journal()
  await tab('Предметы')
  const chainsRow = panel.locator('.kitRow').filter({ hasText: 'Прикормка' })
  await panel.locator('.kitMap select').selectOption('customs')
  assert.match(await chainsRow.innerText(), /0 \/ 1/)
  await panel.locator('.kitMap select').selectOption('woods')
  assert.match(await chainsRow.innerText(), /0 \/ 3/)
  await p.evaluate((q) => window.handlers.quests([q]), watch)
  await tab('Ключи')
  const key = panel.locator('.kitRow').filter({ hasText: 'Ключ от спецтехники' })
  await key.waitFor()
  await key.locator('.kitTick').click()
  await snap('keys')
  await key.locator('.keyPlaces button').first().click()
  await p.locator('.leaflet-popup').waitFor()
  const run = { Mode: 'PvpSeason', Side: 'pmc', Map: 'customs', Start: Date.now() }
  const shot = (X) => p.evaluate((X) => window.handlers.shot({ X, Y: 2.96, Z: -5.91, Angle: 0 }), X)
  await p.evaluate((r) => window.handlers.raid(r), run)
  await shot(110)
  const alert = p.locator('.questAlert')
  await alert.waitFor()
  await snap('alert')
  await p.getByTitle('Скрыть уведомление о цели').click()
  await shot(108)
  assert.equal(await alert.count(), 0)
  await shot(190)
  await shot(115)
  await alert.waitFor()
  await p.getByTitle('Настройки и снимки').click()
  await p.getByRole('switch', { name: 'Уведомления о близких целях' }).click()
  await alert.waitFor({ state: 'detached' })
  await shot(110)
  assert.equal(await alert.count(), 0)
  await p.getByRole('switch', { name: 'Уведомления о близких целях' }).click()
  await p.evaluate((r) => window.handlers.raid({ ...r, Start: r.Start + 1000, Side: 'scav' }), run)
  await shot(110)
  assert.equal(await alert.count(), 0)
  await p.evaluate((r) => window.handlers.raid({ ...r, Start: r.Start + 2000, Mode: 'Pve' }), run)
  await journal()
  await tab('Каппа')
  await tab('Вещи коллекционера')
  assert.equal(await panel.locator('.kitTick').first().getAttribute('aria-checked'), 'false')
  assert.deepEqual(errors, [])
  console.log(
    'Kappa, item totals, key locks, independent modes, proximity and repeat suppression passed',
  )
} finally {
  await browser?.close()
  server.httpServer.close()
}
