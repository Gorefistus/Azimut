import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
await mkdir('.work', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4698, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  for (const locale of ['ru-RU', 'en-US']) {
    const page = await browser.newPage({ locale, viewport: { width: 1100, height: 900 } })
    page.setDefaultTimeout(4600)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      const now = Date.now()
      const h = (window.handlers = {})
      window.diag = {
        Checked: now,
        Since: now - 60000,
        LogState: 'ready',
        LogFile: '2026.12.29_20-34-48_1.4.0.1.49629 application_000.log',
        LogModified: now - 15000,
        Start: 0,
        End: 0,
        Map: '',
        Pending: '',
        FolderState: 'ready',
        Watching: true,
        Scanned: now,
        LatestFile: now - 10000,
        PNGAt: now - 10000,
        PNGResult: 'noRaid',
        secret: 'test-secret',
      }
      window.runtime = {
        EventsOn(k, fn) {
          h[k] = fn
          return () => delete h[k]
        },
        ClipboardSetText: async (text) => {
          window.report = text
        },
      }
      window.go = {
        main: {
          App: {
            Version: async () => '1.3.3',
            CheckForUpdates: async () => '',
            Diagnostics: async () => window.diag,
            Start: async () => {
              h.logs({ State: 'ready', Folder: 'D:\\SecretFolder\\EFT\\Logs' })
              h.status({
                State: 'ready',
                Folder:
                  'C:\\Users\\PrivateUser\\OneDrive\\Documents\\Escape from Tarkov\\Screenshots',
              })
              h.mode('Regular')
              h.idle()
            },
          },
        },
      }
    })
    await page.goto(server.resolvedUrls.local[0])
    await page
      .locator('header button')
      .filter({ has: page.locator('svg.lucide-settings-2') })
      .click()
    const diagnostics = page.locator('.diagnostics')
    await diagnostics.locator('summary').click()
    const has = (re) => diagnostics.getByText(re).first().waitFor()
    await has(/пропущен|Skipped/)
    await has(/application_000.log/)
    assert.equal(await diagnostics.evaluate((el) => el.scrollWidth > el.clientWidth), false)
    await diagnostics.screenshot({ path: '.work/diagnostics-' + locale + '.png' })
    await diagnostics.locator('button').click()
    const report = await page.evaluate(() => window.report)
    assert.match(report, /^Azimut 1\.3\.3/)
    assert.match(report, /noRaid/)
    assert.doesNotMatch(report, /GameStarted/)
    assert.doesNotMatch(report, /PrivateUser|SecretFolder|test-secret|application_000|[A-Z]:\\/i)
    await page.evaluate(() =>
      Object.assign(window.diag, {
        LogState: 'denied',
        FolderState: 'missing',
        PNGResult: 'filename',
      }),
    )
    await has(/Windows отказала|Windows denied/)
    await has(/Папка не найдена|Folder missing/)
    await has(/OneDrive/)
    await has(/имени PNG|PNG filename/)
    await page.evaluate(() =>
      Object.assign(window.diag, {
        LogState: 'ready',
        FolderState: 'ready',
        Start: Date.now() - 40000,
        StartSource: 'TRACE-NetworkGameCreate 6',
        Map: 'customs',
        PNGResult: 'saved',
        LastPoint: window.diag.PNGAt,
      }),
    )
    await has(/Рейд распознан|Raid detected/)
    await has(/записана в маршрут|saved to the route/)
    await has(/TRACE-NetworkGameCreate 6/)
    assert.equal(await diagnostics.evaluate((el) => el.scrollWidth > el.clientWidth), false)
    await has(/Скопировать диагностику|Copy diagnostics/)
    await page.mouse.move(0, 0)
    await diagnostics.screenshot({ path: '.work/start-' + locale + '.png' })
    await diagnostics.locator('button').click()
    assert.match(await page.evaluate(() => window.report), /TRACE-NetworkGameCreate 6/)
    await page.evaluate(() => (window.diag.StartSource = 'GameSpawned + GameStarting'))
    await has(/Предварительный старт|Provisional start/)
    await page.evaluate(() => (window.diag.ConfirmedBy = 'EFT PNG'))
    await has(/Снимок EFT \(PNG\)|EFT screenshot \(PNG\)/)
    await has(/Рейд распознан|Raid detected/)
    await diagnostics.locator('button').click()
    assert.match(await page.evaluate(() => window.report), /Confirmed by · EFT PNG/)
    await page.evaluate(() =>
      window.handlers.shot({ X: 90000, Y: 0, Z: 90000, Angle: 0, At: window.diag.PNGAt }),
    )
    await has(/за пределами|outside the selected map/)
    await page.evaluate(() =>
      Object.assign(window.diag, { End: Date.now(), EndReason: 'PrepareSelectedProfileLocally' }),
    )
    await has(/PrepareSelectedProfileLocally/)
    assert.deepEqual(errors, [])
    console.log(locale, 'diagnostics and clipboard passed')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
