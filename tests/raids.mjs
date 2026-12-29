import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import locations from '../src/locations.json' with { type: 'json' }
const past =
  process.env.AZIMUT_TEST_PREVIEW === '1'
    ? JSON.parse(await readFile('.work/localhistory.json', 'utf8'))
    : {
        Map: 'customs',
        Start: Date.now() - 120000,
        End: Date.now() - 10000,
        Points: [
          { X: -20, Y: 3, Z: 15, Angle: 120, At: Date.now() - 59000 },
          { X: 115, Y: 2, Z: 55, Angle: 90, At: Date.now() - 16000 },
        ],
      }
await mkdir('.work/maps-preview', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4593 } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const p = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(5000)
  let errors = []
  p.on('pageerror', (e) => {
    errors.push(e)
    console.error(e.message)
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  await p.addInitScript((run) => {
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
          SetCleanup: async (v) => {
            window.saved = v
          },
          SetAutoInsert: async (v) => {
            window.insertEnabled = v
          },
          SetInsertInterval: async (min, max) => {
            window.intervalSaved = [min, max]
          },
          Start: async () => {
            h.insertInterval({ Min: 15, Max: 35 })
            h.cleanup('on')
            h.shotBinding({ Known: true, Keys: ['Insert'], Preferred: 'Insert', Insert: true })
            h.autoInsert(false)
            h.mode('Pve')
            h.status({ State: 'ready' })
            h.logs({ State: 'ready' })
            h.history([run])
          },
        },
      },
    }
  }, past)
  await p.goto(server.resolvedUrls.local[0])
  await p.getByTitle('Открыть карту').click()
  await p.getByText('Между рейдами').waitFor()
  const quest = {
    Mode: 'Pve',
    ID: '5936da9e86f7742d65037edf',
    Status: 'active',
    At: Date.now() - 60000,
  }
  const send = (update) => p.evaluate((q) => window.handlers.quests([q]), update)
  await send(quest)
  await p.locator('.point.quest').first().waitFor()
  await p.getByTitle('Задания', { exact: true }).click()
  await p.getByText('Проверка на вшивость', { exact: true }).click()
  await p.screenshot({ path: '.work/quests.png' })
  const status = p.getByLabel('Статус · Проверка на вшивость', { exact: true })
  await status.selectOption('done')
  await p.locator('.point.quest').first().waitFor({ state: 'detached' })
  await p.locator('.questPanel input').fill('проверка на вшивость')
  assert.equal(await status.inputValue(), 'done')
  await status.selectOption('active')
  await p.getByTitle('Задания', { exact: true }).click()
  await p.reload()
  await p.getByTitle('Открыть карту').click()
  await p.locator('.point.quest').first().waitFor()
  await p.locator('.modeChoice select').selectOption('PvpSeason')
  await p.locator('.point.quest').first().waitFor({ state: 'detached' })
  const seasonal = { ...quest, Mode: 'PvpSeason' }
  await send(seasonal)
  await p.locator('.point.quest').first().waitFor()
  await p.evaluate((at) => window.handlers.seasonStart(at), quest.At + 5000)
  await p.locator('.point.quest').first().waitFor({ state: 'detached' })
  await p.reload()
  await p.getByTitle('Открыть карту').click()
  await p.getByText('Между рейдами').waitFor()
  await send(seasonal)
  await p.getByTitle('Задания', { exact: true }).click()
  await p.locator('.seasonDate').waitFor()
  assert.equal(await p.locator('.questRow.active').count(), 0)
  await send({ ...seasonal, At: quest.At + 10000 })
  await p.locator('.questRow.active').first().waitFor()
  await p.getByTitle('Задания', { exact: true }).click()
  await p.locator('.modeChoice select').selectOption('auto')
  await p.locator('.point.quest').first().waitFor()
  await p.getByTitle('Настройки и снимки').click()
  const goals = p.getByRole('switch', { name: 'Цели активных заданий' })
  await goals.click()
  await p.locator('.point.quest').first().waitFor({ state: 'detached' })
  await goals.click()
  await p.locator('.point.quest').first().waitFor()
  await send({ ...quest, At: Date.now() + 1000, Status: 'done' })
  await p.locator('.point.quest').first().waitFor({ state: 'detached' })
  const toggle = p.locator('.cleanup')
  assert.equal(await toggle.getAttribute('aria-checked'), 'true')
  await toggle.click()
  await p.locator('.cleanup[aria-checked="false"]').waitFor()
  assert.equal(await p.evaluate(() => window.saved), 'off')
  await toggle.click()
  await p.locator('.cleanup[aria-checked="true"]').waitFor()
  const permanent = p.locator('.permanent')
  await permanent.click()
  assert.equal(await p.evaluate(() => window.saved), 'on')
  await p.getByRole('button', { name: 'Отмена', exact: true }).click()
  assert.equal(await permanent.getAttribute('aria-checked'), 'false')
  await permanent.click()
  await p.getByText('Включить удаление', { exact: true }).click()
  await p.locator('.permanent[aria-checked="true"]').waitFor()
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await p.evaluate(() => window.saved), 'delete')
  await permanent.click()
  await p.locator('.permanent[aria-checked="false"]').waitFor()
  assert.equal(await p.evaluate(() => window.saved), 'off')
  await toggle.click()
  await p.locator('.cleanup[aria-checked="true"]').waitFor()
  await p.screenshot({ path: '.work/cleanup.png' })
  await p.getByTitle('Настройки и снимки').click()
  const screenshots = []
  for (const l of Object.values(locations)) {
    await p.locator('.mapName').click()
    await p.locator('.mapList .row').filter({ hasText: l.title }).click()
    await p.locator('.mapName span').filter({ hasText: l.title }).waitFor()
    await p.locator('.terrain').waitFor()
    await p.waitForTimeout(170)
    const box = await p.locator('.terrain').evaluate((e) => e.getBBox().width)
    assert.ok(box > 0, l.id)
    if (!l.file)
      assert.ok(
        await p.evaluate(() => {
          const b = document.querySelector('.terrain').getBoundingClientRect()
          return [...document.querySelectorAll('.point.exit')].every((e) => {
            const { x, y, width, height } = e.getBoundingClientRect()
            return (
              x + width / 2 > b.left &&
              x + width / 2 < b.right &&
              y + height / 2 > b.top &&
              y + height / 2 < b.bottom
            )
          })
        }),
        l.id + ' exit outside tile sheet',
      )
    screenshots.push(await p.screenshot({ path: '.work/maps-preview/' + l.id + '.png' }))
  }
  const sheet = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1200, height: 850 } })
  await sheet.setContent(
    '<body style="margin:0;display:grid;grid-template-columns:repeat(4,300px);background:#222">' +
      screenshots
        .map((v) => '<img width="300" src="data:image/png;base64,' + v.toString('base64') + '">')
        .join('') +
      '</body>',
  )
  await sheet.screenshot({ path: '.work/maps-preview/all.png' })
  await p.getByTitle('История рейдов').click()
  await p.locator('.past').waitFor()
  const outcome = p.locator('.historyRow select')
  assert.equal(await outcome.inputValue(), '')
  await outcome.selectOption('Survived')
  assert.equal(await p.locator('.historyRow .outcome small').innerText(), 'Вручную')
  await p.reload()
  await p.getByTitle('Открыть карту').click()
  await p.getByText('Между рейдами').waitFor()
  await p.getByTitle('История рейдов').click()
  assert.equal(await outcome.inputValue(), 'Survived')
  await outcome.selectOption('')
  await p.evaluate((run) => window.handlers.history([{ ...run, Outcome: 'Killed' }]), past)
  await p.locator('.historyRow .outcome.Killed').waitFor()
  await outcome.selectOption('Runner')
  await p.locator('.historyRow .outcome.Runner').waitFor()
  await outcome.selectOption('')
  await p.locator('.historyRow .outcome.Killed').waitFor()
  await p.evaluate((run) => window.handlers.history([run]), past)
  await p.locator('.historyRow .outcome.Killed').waitFor({ state: 'detached' })
  await p.screenshot({ path: '.work/history.png' })
  await p.getByTitle('Итоги рейда').click()
  const report = p.getByRole('dialog', { name: 'Итоги рейда' })
  await report.waitFor()
  await p.keyboard.press('Escape')
  await report.waitFor({ state: 'detached' })
  await p.getByTitle('История рейдов').click()
  await p.locator('.past').click()
  await p.locator('.player.old').waitFor()
  assert.equal(await p.locator('.leaflet-overlay-pane canvas').count(), 1)
  assert.equal(await p.locator('.mapName span').innerText(), 'Таможня')
  await p.waitForTimeout(450)
  await p.screenshot({ path: '.work/route.png' })
  const frame = p.getByRole('slider', { name: 'Снимок маршрута' })
  const prev = p.getByTitle('Предыдущий снимок')
  const next = p.getByTitle('Следующий снимок')
  const nearby = p.locator('.nearby')
  const lastLabels = await nearby.innerText()
  const lastMarker = await p.locator('.player.old').boundingBox()
  assert.ok(await next.isDisabled())
  await prev.click()
  assert.equal(await frame.inputValue(), String(past.Points.length - 1))
  assert.notEqual(await nearby.innerText(), lastLabels)
  await next.click()
  assert.equal(await nearby.innerText(), lastLabels)
  await p.keyboard.press('ArrowLeft')
  assert.equal(await frame.inputValue(), String(past.Points.length - 1))
  await frame.press('Home')
  assert.ok(await prev.isDisabled())
  assert.equal(await frame.inputValue(), '1')
  assert.ok((await p.locator('.fix').innerText()).includes(past.Points[0].X.toFixed(1)))
  assert.equal(await p.locator('.shotPing').count(), 0)
  await p.screenshot({ path: '.work/rewind.png' })
  await p.mouse.click(lastMarker.x + lastMarker.width / 2, lastMarker.y + lastMarker.height / 2)
  await p.waitForFunction(
    (count) => document.querySelector('.archiveNav input')?.value === String(count),
    past.Points.length,
  )
  await frame.press('Home')
  await frame.press('End')
  assert.equal(await nearby.innerText(), lastLabels)
  await p.getByTitle('Вернуться к истории рейдов').click()
  await p.locator('.past').click()
  assert.equal(await frame.inputValue(), String(past.Points.length))
  const scavRun =
    process.env.AZIMUT_SCAV_PREVIEW === '1'
      ? JSON.parse(await readFile('.work/scavhistory.json', 'utf8'))
      : { ...past, Mode: 'PvpSeason', Side: 'scav' }
  await p.getByTitle('Закрыть архив').click()
  await p.evaluate((run) => {
    window.handlers.mode(run.Mode)
    window.handlers.history([run])
  }, scavRun)
  await p.getByTitle('История рейдов').click()
  await p.getByTitle('Итоги рейда').click()
  await report.waitFor()
  await p.locator('.reportMap canvas').waitFor()
  await p.waitForTimeout(280)
  await p.screenshot({ path: '.work/report.png' })
  await p.getByTitle('Закрыть итоги').click()
  await p.getByTitle('История рейдов').click()
  await p.locator('.past').filter({ hasText: 'Таможня · Дикий' }).click()
  const chosen = p.locator('.leftCorner .chosen')
  assert.equal(await chosen.innerText(), 'Дикий')
  await p.locator('.exit-label').getByText('Перекресток', { exact: true }).waitFor()
  await p.waitForTimeout(300)
  await p.screenshot({ path: '.work/scav-route.png' })
  await p.locator('.leftCorner').getByText('ЧВК', { exact: true }).click()
  assert.equal(await chosen.innerText(), 'ЧВК')
  await p.evaluate(() =>
    window.handlers.raid({ Map: 'customs', Mode: 'PvpSeason', Side: 'scav', Start: Date.now() }),
  )
  await p.locator('.raidBanner').filter({ hasText: 'Дикий' }).waitFor()
  assert.equal(await chosen.innerText(), 'Дикий')
  await p.getByTitle('Настройки и снимки').click()
  const useRole = p.getByRole('switch', { name: 'Выходы по роли из лога' })
  await useRole.click()
  assert.equal(await chosen.innerText(), 'ЧВК')
  await useRole.click()
  assert.equal(await chosen.innerText(), 'Дикий')
  await p.evaluate((run) => {
    window.handlers.mode('Pve')
    window.handlers.history([run])
    window.handlers.raid({ Map: 'woods', Mode: 'Pve', Side: 'pmc', Start: Date.now() })
  }, past)
  await p.getByText('Рейд начался').waitFor()
  assert.equal(await chosen.innerText(), 'ЧВК')
  await p.getByText('В рейде', { exact: true }).waitFor()
  await p.getByTitle('Настройки и снимки').click()
  const insert = p.getByRole('switch', { name: 'Автообновление по Insert' })
  assert.equal(await insert.getAttribute('aria-checked'), 'false')
  const range = p.locator('.insertInterval')
  const min = range.locator('input').first()
  const max = range.locator('input').last()
  const save = range.locator('button')
  assert.equal(await min.inputValue(), '15')
  assert.equal(await max.inputValue(), '35')
  for (const invalid of ['4', '', '5.5', '36']) {
    await min.fill(invalid)
    assert.ok(await save.isDisabled())
  }
  await min.fill('5')
  await max.fill('5')
  await save.click()
  assert.deepEqual(await p.evaluate(() => window.intervalSaved), [5, 5])
  assert.ok(await save.isDisabled())
  assert.equal(await insert.getAttribute('aria-checked'), 'false')
  await max.fill('17')
  await save.click()
  assert.deepEqual(await p.evaluate(() => window.intervalSaved), [5, 17])
  await insert.click()
  assert.equal(await p.evaluate(() => window.insertEnabled), true)
  await p.evaluate(() => window.handlers.nextInsert(Date.now() + 9000))
  await p.getByTitle('Настройки и снимки').click()
  await p.locator('.stopInsert').waitFor()
  assert.equal(await frame.count(), 0)
  assert.equal(await p.locator('.player').count(), 0)
  assert.equal(await p.locator('.mapName span').innerText(), 'Лес')
  await p.evaluate(() => window.handlers.shot({ X: 30, Y: 12, Z: 140, Angle: 0 }))
  await p.locator('.player').waitFor()
  await p.locator('.shotPing').waitFor()
  await p.locator('.nearby').waitFor()
  await p.waitForTimeout(240)
  await p.screenshot({ path: '.work/live.png' })
  await p.locator('.stopInsert').click()
  await p.locator('.stopInsert').waitFor({ state: 'detached' })
  assert.equal(await p.evaluate(() => window.insertEnabled), false)
  await p.getByTitle('История рейдов').click()
  assert.ok(await p.locator('.past').isDisabled())
  await p.evaluate((run) => window.handlers.raidEnd(run), past)
  await report.waitFor()
  await p.locator('.reportMap canvas').waitFor()
  assert.equal(await p.locator('.reportData strong').last().innerText(), String(past.Points.length))
  await p.evaluate((run) => window.handlers.history([{ ...run, Outcome: 'Survived' }]), past)
  await p.locator('.report .outcome.Survived').waitFor()
  await p.setViewportSize({ width: 850, height: 540 })
  assert.ok(
    await report.evaluate(
      (el) => el.clientHeight === el.scrollHeight && el.clientWidth === el.scrollWidth,
    ),
  )
  await p.locator('.reportReview').click()
  await frame.waitFor()
  await p.getByTitle('Закрыть архив').click()
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.evaluate(() =>
    window.handlers.raidEnd({
      Map: 'woods',
      Start: Date.now() - 40000,
      End: Date.now(),
      Points: null,
    }),
  )
  await report.getByText('Снимков за этот рейд нет').waitFor()
  assert.equal(await p.locator('.reportReview').count(), 0)
  await p.evaluate(() => window.handlers.raid({ Map: 'woods', Mode: 'Pve', Start: Date.now() }))
  await report.waitFor({ state: 'detached' })
  await p.getByTitle('Настройки и снимки').click()
  await p.getByRole('switch', { name: 'Итоги после рейда' }).click()
  await p.evaluate(() =>
    window.handlers.raidEnd({ Map: 'woods', Start: Date.now() - 20000, End: Date.now() }),
  )
  await p.getByText('Рейд завершён').waitFor()
  await p.getByText('Между рейдами').waitFor()
  assert.equal(await p.locator('.player').count(), 0)
  await p.getByTitle('Настройки и снимки').click()
  for (const name of ['Пинг нового снимка', 'Ближайшие ориентиры', 'Начало и конец рейда'])
    await p.getByRole('switch', { name }).click()
  await p.reload()
  await p.getByText('Между рейдами').waitFor()
  await p.evaluate(() => {
    window.handlers.raid({ Map: 'reserve', Mode: 'PvpSeason' })
    window.handlers.shot({ X: 149, Y: 0, Z: -124, Angle: 12 })
  })
  await p.locator('.player').waitFor()
  assert.equal(await p.locator('.shotPing,.nearby,.raidBanner').count(), 0)
  assert.deepEqual(errors, [])
  console.log('13 locations, archive, map switching and reset passed')
} finally {
  await browser?.close()
  server.httpServer.close()
}
