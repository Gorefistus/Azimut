import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { bundled, bundledRaw } from '../src/quest-data/bundled.mjs'
import { modeIDs } from '../src/catalog-updates.mjs'

await mkdir('.work', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4705, strictPort: true } })
const id = '5c10f94386f774227172c572'
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  for (const locale of ['ru-RU', 'en-US']) {
    const ru = locale === 'ru-RU'
    const page = await browser.newPage({ locale, viewport: { width: 1366, height: 900 } })
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.setDefaultTimeout(5000)
    await page.addInitScript((id) => {
      const h = (window.handlers = {})
      window.committed = []
      window.runtime = {
        WindowIsFullscreen: async () => false,
        EventsOn(key, fn) {
          h[key] = fn
          return () => {}
        },
      }
      window.go = {
        main: {
          App: {
            Start: async () => {
              h.status({ State: 'ready' })
              h.logs({ State: 'ready' })
              h.mode('Regular')
              h.quests(
                ['Pve', 'Regular', 'PvpSeason'].map((Mode) => ({
                  Mode,
                  ID: id,
                  At: 15000,
                  Status: 'active',
                })),
              )
              h.idle()
            },
            CachedQuestCatalog: async () => null,
            FetchQuestCatalog: async (mode) => {
              if (!window.remote || mode !== 'Regular') throw new Error('offline')
              return window.remote
            },
            CommitQuestCatalog: async (mode, token) => window.committed.push([mode, token]),
          },
        },
      }
    }, id)
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('[data-map="woods"] .hqItem').first().waitFor()
    const settings = page.locator('header button:has(.lucide-settings-2)')
    const info = page.locator('.catalogSettings')
    await settings.click()
    await info.locator('summary').click()
    const daily = info.locator('input')
    assert.equal(await daily.isChecked(), true)
    await info.screenshot({ path: '.work/catalogs-' + locale + '.png' })
    await daily.uncheck()
    for (const mode of modeIDs) {
      const count = await info.locator('[data-mode="' + mode + '"] b span').innerText()
      assert.equal(Number(count), bundled(mode, ru ? 'ru' : 'en').catalog.length)
    }
    const raw = structuredClone(bundledRaw('Regular'))
    const title = raw.tasks.tasks[id].name
    raw.ru[title] = raw.en[title] = 'Updated quest name'
    await page.evaluate(
      (snapshot) => {
        window.remote = snapshot
      },
      {
        Mode: 'Regular',
        UpdatedAt: Date.now(),
        Token: 'test',
        Tasks: JSON.stringify(raw.tasks),
        En: JSON.stringify(raw.en),
        Ru: JSON.stringify(raw.ru),
      },
    )
    await info.locator('button').click()
    await info.locator('[data-mode="PvpSeason"] [role=alert]').waitFor()
    assert.deepEqual(await page.evaluate(() => window.committed), [['Regular', 'test']])
    await settings.click()
    const marker = page.locator('[data-map="woods"] .hqItem').filter({ hasText: 'MS2000' })
    assert.match(await marker.innerText(), /×3/)
    await marker.click({ button: 'right' })
    assert.match(await marker.innerText(), /×2/)
    const profile = page.locator('.headquarters .modeChoice select')
    await profile.selectOption('Pve')
    assert.match(await marker.innerText(), /×3/)
    await profile.selectOption('auto')
    assert.match(await marker.innerText(), /×2/)
    await page.getByText(ru ? 'Скрытые · 1' : 'Hidden · 1').click()
    await page.locator('.restoreSupply').filter({ hasText: 'MS2000' }).click()
    assert.match(await marker.innerText(), /×3/)
    await page.locator('header button.hqNav').last().click()
    await page.locator('.mapName').click()
    await page
      .locator('.mapList .row')
      .filter({ hasText: ru ? /^Лес$/ : /^Woods$/ })
      .click()
    const journal = page.locator('header button:has(.lucide-flag)')
    await journal.click()
    const panel = page.locator('.questPanel')
    await panel.getByText('Updated quest name', { exact: true }).click()
    await panel.locator('.objectiveCheck').first().click()
    await panel.locator('.objectiveRow:not(.complete) > button').first().click()
    await page.locator('.questPopup .objectiveCheck').click()
    await page.locator('.questPopup').waitFor({ state: 'detached' })
    assert.equal(await page.locator('.point.quest').count(), 1)
    await page.locator('.mapBtns button:has(.lucide-scan)').click()
    await page.locator('.point.quest').click()
    await page
      .locator('.questPopup')
      .waitFor()
      .catch(async (err) => {
        await page.screenshot({ path: '.work/goal-error.png' })
        throw err
      })
    await page.keyboard.press('Escape')
    await page.reload()
    assert.match(await marker.innerText(), /×1/)
    await settings.click()
    await info.locator('summary').click()
    assert.equal(await daily.isChecked(), false)
    await settings.click()
    await page.locator('header button.hqNav').last().click()
    await page.locator('.mapName').click()
    await page
      .locator('.mapList .row')
      .filter({ hasText: ru ? /^Лес$/ : /^Woods$/ })
      .click()
    await journal.click()
    await panel.locator('.qTitle').first().click()
    assert.equal(await panel.locator('.objectiveCheck[aria-checked=true]').count(), 2)
    await panel.screenshot({ path: '.work/progress-' + locale + '.png' })
    await journal.click()
    await page.locator('.modeChoice select').selectOption('Pve')
    await journal.click()
    await panel.locator('.qTitle').first().click()
    assert.equal(await panel.locator('.objectiveCheck[aria-checked=true]').count(), 0)
    assert.deepEqual(errors, [])
    console.log(locale, 'catalog switching, refresh and fallback, map, packing and progress passed')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
