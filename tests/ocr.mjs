import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
await mkdir('.work', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4693, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  for (const locale of ['ru-RU', 'en-US']) {
    const page = await browser.newPage({ locale, viewport: { width: 1366, height: 768 } })
    const errors = []
    page.setDefaultTimeout(4500)
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.addInitScript(() => {
      const h = (window.handlers = {})
      const run = (window.testRun = {
        Map: 'factory',
        Mode: 'Regular',
        Side: 'pmc',
        Start: Date.now() - 96000,
        End: 0,
        Points: [],
      })
      window.runtime = {
        EventsOn: (k, f) => {
          h[k] = f
          return () => delete h[k]
        },
      }
      window.inputs = []
      window.go = {
        main: {
          App: {
            Version: async () => '1.3.0',
            CheckForUpdates: async () => {
              window.checkedWithOCR = true
              return ''
            },
            ConfigureOCR: async (mode, lang) => {
              window.config = [mode, lang]
            },
            Start: async () => {
              h.logs({ State: 'ready' })
              h.status({ State: 'ready' })
              h.insertInterval({ Min: 15, Max: 35 })
              h.raid({ ...run })
              h.ocrState('live')
            },
            SubmitOCR: async (result) => {
              window.inputs.push(result)
              if (result.type === 'summary') {
                Object.assign(run, {
                  End: Date.now(),
                  Outcome: result.outcome,
                  OutcomeSource: 'ocr',
                  OCR: {},
                })
                h.raidEnd({ ...run })
              }
              if (result.type === 'kills')
                run.OCR = { ...result.recognized, entries: result.entries }
              if (result.type === 'statistics')
                run.OCR = { ...run.OCR, ...result.combat, ammoUsed: result.ammoUsed }
              h.ocrRaid({ ...run })
              return true
            },
          },
        },
      }
      const screen = (rows) => ({
        width: 1000,
        height: 500,
        words: rows.map((text, i) => ({ text, x: 12, y: 22 * i, w: 400, h: 16 })),
      })
      window.frame = (key, rows, panel) =>
        h.ocrFrame(
          run.Start,
          Date.now(),
          JSON.stringify({
            header: screen([]),
            [key]: screen(rows),
            panel: panel ? screen(panel) : null,
          }),
        )
    })
    await page.goto(server.resolvedUrls.local[0])
    await page.waitForFunction(() => window.handlers?.raid && window.config)
    assert.deepEqual(await page.evaluate(() => window.config), ['visible', 'auto'])
    await page.evaluate(() =>
      window.frame('hud', [
        'ВЫХОД01 Подвалы',
        'ВЫХОД02 Ворота З',
        'ВЫХОД@З Ворота а',
        'ВЫХОДИ Ворота у медицинской палатки',
        'ВЫХОДЕ Ворота во дворе',
        navigator.language === 'en-US' ? 'TRANSIT01 Transit to Woods' : 'ПЕРЕХОДИ Переход на Лес',
      ]),
    )
    await page.locator('.extractsLive summary').click()
    assert.equal(await page.locator('.extractList [data-raid-exit=listed]').count(), 4)
    assert.equal(await page.locator('.extractList [data-raid-exit=possible]').count(), 1)
    await page.locator('.raidBanner').waitFor({ state: 'detached', timeout: 8000 })
    await page.screenshot({ path: '.work/ocr-map-' + locale + '.png' })
    await page.locator('.extractList [data-raid-exit=listed]').first().click()
    await page.locator('.leaflet-popup').waitFor()
    await page.evaluate(() => window.frame('full', ['РЕЙД ОКОНЧЕН'], ['Выжил']))
    await page.locator('.report .outcome.Survived').waitFor()
    assert.equal(await page.locator('.extractsLive').count(), 0)
    await page.evaluate(() => {
      for (let i = 0; i < 2; i++)
        window.frame('full', [
          'ОКОНЧЕН',
          'ФРАКЦИЯ СТАТУС',
          '1 Завод 00:00:14 Ник Дикий В голову (MPX, 19.5 м)',
        ])
      window.frame('full', [
        'ОКОНЧЕН',
        'Боеприпасов израсходовано 6',
        'Убито диких 1',
        'Убийств в голову 1',
        'Количество попаданий 1',
      ])
    })
    await page.locator('.combatReport summary').click()
    await page.getByText('MPX', { exact: true }).waitFor()
    assert.deepEqual(await page.evaluate(() => window.inputs.map((r) => r.type)), [
      'summary',
      'kills',
      'statistics',
    ])
    await page.evaluate(() => {
      window.handlers.ocrRaid({
        ...window.testRun,
        OCR: {
          entries: [{ number: 1, faction: 'BOSS' }],
          incomplete: true,
          scav: 1,
          boss: 1,
          hits: 24,
          ammoUsed: 33,
          combat: { scav: 1, fatalHits: 2 },
        },
      })
    })
    await page.locator('.ocrFromStats').waitFor()
    assert.equal(await page.locator('.ocrEntry').count(), 2)
    assert.match(await page.locator('.combatReport summary').innerText(), /· 2$/)
    assert.match(await page.locator('.ocrFromStats').innerText(), /Дикий|Scav/)
    await page.screenshot({ path: '.work/ocr-result-' + locale + '.png' })
    await page.locator('.report .outcome select').selectOption('Killed')
    await page.locator('.report .outcome.Killed').waitFor()
    await page.locator('.reportTop button').click()
    await page.locator('.ocrTotals').waitFor()
    await page.setViewportSize({ width: 870, height: 555 })
    await page.locator('.hqRun').first().click()
    await page.locator('.report .outcome.Killed').waitFor()
    await page.locator('.reportTop button').click()
    await page
      .locator('header button')
      .filter({ has: page.locator('svg.lucide-settings-2') })
      .click()
    assert.equal(await page.evaluate(() => window.checkedWithOCR), true)
    await page.locator('.insertInterval').screenshot({ path: '.work/interval-' + locale + '.png' })
    const toggle = page.locator('.ocrSettings [role=switch]')
    assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    await page.locator('.ocrSettings select').first().selectOption('window')
    await page.waitForFunction(() => window.config[0] === 'window')
    await toggle.click()
    await page.waitForFunction(() => window.config[0] === 'off')
    assert.equal(await page.locator('.ocrSettings select').count(), 0)
    await page.reload()
    await page.waitForFunction(() => window.config?.[0] === 'off')
    await page
      .locator('header button')
      .filter({ has: page.locator('svg.lucide-settings-2') })
      .click()
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    await toggle.click()
    await page.waitForFunction(() => window.config[0] === 'window')
    assert.equal(await page.locator('.ocrSettings select').first().inputValue(), 'window')
    await page.screenshot({ path: '.work/ocr-toggle-' + locale + '.png' })
    assert.deepEqual(errors, [])
    console.log(locale, 'OCR flow passed')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
