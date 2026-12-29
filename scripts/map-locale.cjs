// Cached json.tarkov.dev/regular/{maps,maps_ru,maps_en,items_en} from the same
// snapshot as the points. Only the resulting dictionary ships with the app.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const points = { customs: require('../src/points.json'), ...require('../src/other-points.json') }
const source = (name) => {
  const json = JSON.parse(fs.readFileSync('.work/' + name + '.json', 'utf8'))
  return json.data || json
}
const maps = source('allmaps')
const ru = source('maps_ru-data')
const en = source('maps-en')
const items = source('items_en-full')
const result = { maps: {}, exit: {}, key: {}, loot: {} }
for (const [id, base] of Object.entries(points)) {
  const map = maps.find((m) => m.normalizedName === id)
  result.maps[id] = en[map.name]
  assert.ok(result.maps[id], id)
  // The snapshot includes some exits from other maps on Ground Zero.
  // Join by the localized name, not the position in that array.
  for (const point of base.filter((p) => p.type === 'exit')) {
    const exit = map.extracts.find((e) => ru[e.name] === point.title && e.faction === point.side)
    const title = en[exit?.name]
    assert.ok(title, id + ' ' + point.title)
    if (point.side === 'shared' && point.title === 'Переход на Берег') continue
    result.exit[point.title] = title
  }
  // Locks and containers retain the original order, including colocated keys.
  for (const [type, records] of [
    ['key', map.locks],
    ['loot', map.lootContainers],
  ]) {
    const list = base.filter((p) => p.type === type)
    assert.equal(list.length, records.length, id)
    records.forEach((record, i) => {
      const { x, y, z, title } = list[i]
      const p = record.position
      assert.ok(Math.hypot(x - p.x, y - p.y, z - p.z) < 0.01, id + ' ' + title)
      const name = type === 'key' ? items[record.key + ' Name'] : en[record.lootContainer + ' Name']
      const translated = title === 'Контейнер' ? 'Container' : title === 'Труп дикого' ? 'Dead Scav' : name
      assert.ok(translated, id + ' ' + title)
      if (result[type][title]) assert.equal(result[type][title], translated, title)
      result[type][title] = translated
    })
  }
}
fs.writeFileSync('src/map-en.json', JSON.stringify(result, null, 2) + '\n')
