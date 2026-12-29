// Render the same compass used in the header at Windows icon sizes.
import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
const svg = await readFile('public/azimut.svg', 'utf8')
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
const parts = [header]
let offset = header.length
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  await page.setContent('<style>body{margin:0}svg{display:block}</style>' + svg)
  for (const [i, size] of sizes.entries()) {
    await page.setViewportSize({ width: size, height: size })
    const data = await page.screenshot({ omitBackground: true })
    const at = 6 + i * 16
    header[at] = header[at + 1] = size % 256
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(data.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    parts.push(data)
    offset += data.length
  }
  await writeFile('scripts/azimut.ico', Buffer.concat(parts))
} finally {
  await browser.close()
}
