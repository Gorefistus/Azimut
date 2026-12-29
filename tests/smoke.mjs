import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import points from '../src/points.json' with { type: 'json' }
await mkdir('.work', { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4592 } })
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1440, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e)
    console.error(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text())
  })
  page.setDefaultTimeout(4500)
  await page.goto(server.resolvedUrls.local[0])
  await page.getByTitle('Открыть карту').click()
  await page.locator('.terrain').waitFor()
  for (const [width, height] of [
    [850, 540],
    [1366, 768],
    [1920, 1080],
    [1440, 850],
  ]) {
    await page.setViewportSize({ width, height })
    await page.getByTitle('Вся карта').click()
    for (const [side, name] of [
      ['scav', 'Дикий'],
      ['pmc', 'ЧВК'],
    ]) {
      await page.locator('.leftCorner').getByText(name, { exact: true }).click()
      const expected = points
        .filter((p) => p.type === 'exit' && [side, 'shared'].includes(p.side))
        .map((p) => p.title)
      const titles = page.locator('.exit-label span')
      await page
        .locator('.exit-label')
        .getByText(side === 'scav' ? 'Перекресток' : 'Блокпост ООН', { exact: true })
        .waitFor()
      await page.screenshot({ path: `.work/${side}-${width}.png` })
      assert.deepEqual((await titles.allTextContents()).sort(), expected.sort())
      const problems = await page.evaluate(() => {
        const view = document.querySelector('.map').getBoundingClientRect()
        const labels = [...document.querySelectorAll('.exit-label')]
        const issues = []
        const rects = [...document.querySelectorAll('.point.exit,.mapBtns')].map((e) =>
          e.getBoundingClientRect(),
        )
        for (const label of labels) {
          const r = label.getBoundingClientRect()
          if (r.left < view.left || r.right > view.right || r.top < view.top || r.bottom > view.bottom)
            issues.push('clipped: ' + label.innerText)
          if (
            rects.some(
              (b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top,
            )
          )
            issues.push('overlap: ' + label.innerText)
          rects.push(r)
        }
        return issues
      })
      assert.deepEqual(problems, [], `${side} ${width}: ${problems}`)
    }
  }
  await page.screenshot({ path: '.work/preview.png' })
  assert.equal(await page.getByRole('button', { name: 'Демо' }).count(), 0)
  assert.equal(await page.locator('.player').count(), 0)
  assert.equal(await page.locator('.leaflet-tile-pane .terrain').count(), 1)
  await page.getByText('Слои', { exact: true }).click()
  await page.getByText('Контейнеры', { exact: true }).click()
  await page.getByText('Ключи', { exact: true }).click()
  assert.ok((await page.locator('.point.loot').count()) > 10)
  await page.getByText('Слои', { exact: true }).click()
  await page.getByPlaceholder('Найти на карте').fill('314')
  await page.locator('.results button').first().click()
  await page.locator('.descriptions').waitFor()
  assert.equal(await page.locator('.rightCorner .chosen').innerText(), '3')
  await page.waitForTimeout(350)
  await page.screenshot({ path: '.work/detail.png' })
  await page.setViewportSize({ width: 860, height: 550 })
  await page.getByTitle('Настройки и снимки').click()
  await page.screenshot({ path: '.work/settings.png' })
  assert.deepEqual(errors, [])
  console.log('Browser smoke test passed')
} finally {
  await browser?.close()
  server.httpServer.close()
}
