import test from 'node:test'
import assert from 'node:assert/strict'
import others from '../src/other-points.json' with { type: 'json' }
import { matchRaidExits } from '../src/map-exits.mjs'

process.env.AZIMUT_LANG = 'en'
const { localizePoints } = await import('../src/map-locale.mjs')

const factory = {
  type: 'exits',
  exits: [
    { title: 'Ворота 3', text: 'Ворота З' },
    { title: 'Подвалы', text: 'Подвалы' },
    { title: 'Ворота 0', text: 'Ворота а', inferred: true },
    { title: null, text: 'Ворота' },
  ],
  transits: ['Переход на Лес', 'Переход на Таможню'],
}

test('only raid list matches are highlighted and transits are separate', () => {
  const data = matchRaidExits(others.factory, 'pmc', factory)
  assert.equal(data.listed, 2)
  assert.deepEqual(
    data.rows.map((r) => r.state),
    ['listed', 'listed', 'possible', 'unknown'],
  )
  assert.deepEqual(data.transits, factory.transits)
  assert.equal(data.state({ ...data.rows[0].point }), 'listed')
  assert.equal(data.state(others.factory.find((p) => p.title === 'Ворота 2')), 'unlisted')
  assert.equal(data.state({ type: 'key' }), undefined)
  assert.equal(matchRaidExits(others.factory, 'pmc', null), null)
  assert.equal(matchRaidExits(others.factory, 'pmc', { exits: [] }), null)
})

test('localized points retain the source title and respect the current role', () => {
  const points = localizePoints(others.factory, 'factory')
  const data = matchRaidExits(points, 'scav', factory)
  assert.equal(data.listed, 1)
  assert.equal(data.rows[0].text, 'Gate 3')
  assert.equal(data.rows[0].point.side, 'scav')
  assert.ok(data.rows.slice(1).every((r) => !r.point))
  assert.equal(matchRaidExits(others.woods, 'scav', factory).listed, 0)
})

test('a shared alias can resolve on the active map, ambiguous coordinates cannot', () => {
  const scan = { exits: [{ title: null, text: 'Emercom Checkpoint' }] }
  const points = others['ground-zero']
  const data = matchRaidExits(points, 'pmc', scan)
  assert.equal(data.rows[0].point.title, 'Пункт МЧС')
  assert.equal(data.rows[0].point.side, 'shared')
  const duplicate = { ...data.rows[0].point, x: 123 }
  const ambiguous = matchRaidExits([...points, duplicate], 'pmc', scan)
  assert.equal(ambiguous.listed, 0)
  assert.equal(ambiguous.rows[0].point, undefined)
  assert.equal(ambiguous.state(duplicate), undefined)
})

test('duplicate role pins and repeated rows count once, direct readings beat guesses', () => {
  const points = others.lighthouse
  const row = { title: 'Переход на Берег' }
  const data = matchRaidExits(points, 'pmc', { exits: [{ ...row, inferred: true }, row] })
  assert.equal(data.rows.length, 1)
  assert.equal(data.rows[0].point.side, 'pmc')
  assert.equal(data.listed, 1)
  assert.equal(data.state(data.rows[0].point), 'listed')
})
