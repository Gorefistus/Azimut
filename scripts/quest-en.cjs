// Run node scripts/quest-en.cjs from the repository root after quests.cjs and
// quest-kit.cjs. Save the matching https://json.tarkov.dev/regular/{tasks,
// tasks_ru,tasks_en,items_en} responses or their data fields as .work/<name>-full.json.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const load = (name) => {
  const json = require('../.work/' + name + '-full.json')
  return json.data || json
}
const { tasks, questItems } = load('tasks')
const ru = load('tasks_ru')
const en = load('tasks_en')
const itemNames = load('items_en')
const catalog = require('../src/quests.json')
const kit = require('../src/quest-kit.json')

// Missing from tasks_en in the bundled snapshot. Prefer upstream if it returns.
const fallback = { '673f5065cdfe082966842575': 'Complete the main objective as soon as possible' }
function checked(text, id) {
  assert.ok(text?.trim() && !/[\p{Script=Cyrillic}�]/u.test(text), 'Missing translation for ' + id)
  return text.trim()
}
const translated = (key) => checked(en[key] || fallback[key], key)
const names = {}
function item(id) {
  names[id] = checked(itemNames[id + ' Name'] || en[questItems[id]?.name], id)
}

// Identical Russian descriptions can have different English text. Keep one
// title and an ordered list of hints per quest, without duplicating geometry.
const quests = {}
const alternatives = {}
for (const q of catalog) {
  const task = tasks[q.id]
  assert.equal(ru[task.name], q.title, q.id)
  assert.equal(task.objectives.length, q.objectives.length, q.id)
  const hints = task.objectives.map((o, index) => {
    const possible = o.possibleLocations?.length
    const original =
      (o.optional ? 'По желанию · ' : '') +
      ru[o.description] +
      (possible ? ' · Возможное место' : '')
    assert.equal(q.objectives[index].hint, original, o.id)
    return (
      (o.optional ? 'Optional · ' : '') +
      translated(o.description) +
      (possible ? ' · Possible location' : '')
    )
  })
  quests[q.id] = [translated(task.name), ...hints]
  const entry = kit[q.id]
  if (!entry) continue
  for (const group of entry.keys) for (const lock of group.locks) item(lock.id)
  for (const need of entry.needs) {
    const ids = need.code.split('+')
    if (need.options) {
      assert.equal(need.options.length, ids.length)
      const objective = task.objectives.find((o) => ru[o.description] === need.title)
      assert.ok(objective, need.title)
      const title = translated(objective.description)
      if (alternatives[need.title]) assert.equal(alternatives[need.title], title)
      alternatives[need.title] = title
    }
    ids.forEach(item)
  }
}
const section = (data) =>
  '{\n' +
  Object.entries(data)
    .map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v))
    .join(',\n') +
  '\n}'
fs.writeFileSync(
  'src/quest-en.json',
  '{"quests":' +
    section(quests) +
    ',"names":' +
    section(names) +
    ',"alternatives":' +
    section(alternatives) +
    '}\n',
)
console.log(catalog.length, 'quests,', Object.keys(names).length, 'items and keys')
