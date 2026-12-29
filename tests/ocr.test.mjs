import test from 'node:test'
import assert from 'node:assert/strict'
import { liveReader, shownExits, combatTotals, killList, ocrPreferences } from '../src/ocr.mjs'
import { resolveRaids, outcomeOf } from '../src/outcomes.mjs'

test('explicit OCR toggle defaults on and preserves legacy off and capture preferences', () => {
  assert.deepEqual(ocrPreferences(), { enabled: true, mode: 'visible', language: 'auto' })
  assert.deepEqual(ocrPreferences({ mode: 'off', language: 'ru-RU' }), {
    enabled: false,
    mode: 'visible',
    language: 'ru-RU',
  })
  const saved = { enabled: false, mode: 'window', language: 'en-US' }
  assert.deepEqual(ocrPreferences(saved), saved)
  assert.equal(ocrPreferences({ mode: 'visible', language: 'auto' }).enabled, true)
})

test('Factory report reconciles one missing Scav, then replaces it with the late row', () => {
  const boss = { number: 1, faction: 'BOSS' }
  const data = {
    entries: [boss],
    scav: 1,
    boss: 1,
    pmc: 0,
    incomplete: true,
    combat: { scav: 1, hits: 24, fatalHits: 2 },
  }
  const list = killList(data)
  assert.deepEqual(list, { entries: [boss], missing: [{ key: 'scav', count: 1 }], total: 2 })
  assert.equal(data.entries.length, 1)
  const late = killList({ ...data, entries: [boss, { number: 2, faction: 'SCAV', weapon: 'MPX' }] })
  assert.equal(late.total, 2)
  assert.deepEqual(late.missing, [])
  assert.equal(late.entries[1].weapon, 'MPX')
})

test('only explicit faction counts add rows and BEAR and USEC share the PMC count', () => {
  assert.deepEqual(killList({ scav: 2, combat: { scav: 2, pmc: 1 } }).missing, [
    { key: 'pmc', count: 1 },
    { key: 'scav', count: 2 },
  ])
  assert.equal(killList({ headshots: 1, fatalHits: 2, hits: 24 }).total, 0)
  const entries = [
    { number: 1, faction: 'BEAR' },
    { number: 2, faction: 'USEC' },
  ]
  assert.equal(killList({ entries, combat: { pmc: 2 } }).total, 2)
  assert.equal(killList({ entries, combat: { pmc: 3 } }).total, 3)
  assert.equal(killList({ entries, combat: { pmc: 1 } }).total, 2)
  assert.equal(killList({ scav: 0, noKills: true }).total, 0)
})

const screen = (...rows) => ({
  width: 1200,
  height: 600,
  words: rows.map((text, i) => ({ text, x: 0, y: 24 * i, w: 400, h: 16 })),
})

test('OCR markers stay bound to the active raid and are cleared for a new start', () => {
  const read = liveReader()
  const raid = { Start: 1000, Map: 'factory', Side: 'pmc' }
  const frame = { header: screen(), hud: screen('ВЫХОД01 Подвалы', 'ВЫХОД02 Ворота З') }
  const snap = read(1000, 1200, frame)
  assert.equal(shownExits(snap, raid, 'factory', 'pmc', null), snap)
  assert.equal(shownExits(snap, raid, 'factory', 'scav', null), null)
  assert.equal(shownExits(snap, raid, 'woods', 'pmc', null), null)
  assert.equal(shownExits(snap, raid, 'factory', 'pmc', raid), null)
  assert.equal(shownExits(snap, null, 'factory', 'pmc', null), null)
  assert.equal(shownExits(snap, { ...raid, Start: 3500 }, 'factory', 'pmc', null), null)
  assert.equal(read(1000, 1300, frame), null)
  assert.equal(read(1000, 1600, { header: screen(), hud: screen('ВЫХОД01 Подвалы') }), null)
  assert.equal(read(3500, 4000, frame).start, 3500)
  assert.equal(read(1000, 4500, frame), null)
})

test('manual outcome beats game logs, logs beat OCR and OCR beats default', () => {
  const r = { Start: 1, Outcome: 'Survived', OutcomeSource: 'ocr', OCR: { pmc: 1 } }
  const log = { Start: 1, Outcome: 'Runner' }
  const base = resolveRaids([r], [], { 1: 'Killed' }).history[0]
  assert.equal(outcomeOf(base), 'Survived')
  assert.equal(base.DefaultOutcome, '')
  const corrected = resolveRaids([r], [log], { 1: 'Killed' }).history[0]
  assert.equal(outcomeOf(corrected), 'Runner')
  assert.equal(corrected.OutcomeSource, undefined)
  assert.equal(corrected.OCR.pmc, 1)
  assert.equal(outcomeOf(corrected, 'Left'), 'Left')
})

test('HQ includes explicit zeroes while omitting unobserved values', () => {
  assert.deepEqual(
    combatTotals([
      { OCR: { scav: 1, pmc: 0 } },
      { OCR: { scav: 2, headshots: 1 } },
      { OCR: { outcome: 'Survived' } },
      {},
    ]),
    { raids: 2, sums: { scav: 3, pmc: 0, headshots: 1 } },
  )
})
