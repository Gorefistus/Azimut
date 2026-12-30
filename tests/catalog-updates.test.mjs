import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogUpdates, modeIDs } from '../src/catalog-updates.mjs'
import { bundledRaw } from '../src/quest-data/bundled.mjs'
import { builtIn, decodeCatalog } from '../src/quest-locale.mjs'

const day = 86400000
test('download validation accepts all three complete catalogs and rejects mismatched or truncated data', () => {
  for (const Mode of modeIDs) {
    const { tasks, ru, en } = bundledRaw(Mode)
    const row = {
      Mode,
      UpdatedAt: Date.now(),
      Tasks: JSON.stringify(tasks),
      Ru: JSON.stringify(ru),
      En: JSON.stringify(en),
    }
    assert.deepEqual(decodeCatalog(row, Mode), builtIn(Mode))
    assert.throws(() => decodeCatalog({ ...row, Mode: 'wrong' }, Mode))
    assert.throws(() => decodeCatalog({ ...row, Tasks: '{"tasks":{}}' }, Mode))
    assert.throws(() => decodeCatalog({ ...row, Ru: '{}' }, Mode))
    assert.throws(() => decodeCatalog({ ...row, En: '{}' }, Mode))
  }
})
function fixture() {
  const state = { now: day * 100, cache: {}, calls: [], displayed: {} }
  const app = {
    CachedQuestCatalog: async (mode) => state.cache[mode],
    FetchQuestCatalog: async (mode) => {
      state.calls.push(mode)
      return { Mode: mode, UpdatedAt: state.now, Token: 'verify-' + mode }
    },
    CommitQuestCatalog: async (mode, token) => {
      assert.equal(token, 'verify-' + mode)
      state.cache[mode] = { Mode: mode, UpdatedAt: state.now }
    },
  }
  const build = () =>
    catalogUpdates(
      app,
      (response, mode) => {
        assert.equal(response.Mode, mode)
        return 'catalog-' + mode
      },
      (mode, change) => {
        state.displayed[mode] = { ...state.displayed[mode], ...change }
      },
      () => state.now,
    )
  return { app, state, build }
}

test('refresh starts with the selected mode and respects a full day across restarts', async () => {
  const { state, build } = fixture()
  const run = build()
  await run.load()
  await run.check('PvpSeason', false, () => true)
  assert.deepEqual(state.calls, ['PvpSeason', 'Regular', 'Pve'])
  run.close()
  const next = build()
  state.calls = []
  state.now += day - 1
  await next.load()
  for (const id of modeIDs) {
    assert.equal(state.displayed[id].data, 'catalog-' + id)
    assert.equal(state.displayed[id].status, 'cached')
  }
  await next.check('Regular', false, () => true)
  assert.deepEqual(state.calls, [])
  state.now++
  await next.check('Regular', false, () => true)
  assert.deepEqual(state.calls, modeIDs)
})

test('manual refresh keeps the last good mode on invalid download, network or disk failure', async () => {
  const { state, app, build } = fixture()
  const run = build()
  await run.load()
  await run.check('Regular', false, () => true)
  const before = structuredClone(state.cache)
  state.now += 5000
  const fetch = app.FetchQuestCatalog
  app.FetchQuestCatalog = async (mode) => {
    if (mode === 'Pve') throw new Error('offline')
    if (mode === 'Regular') return { Mode: 'Pve', UpdatedAt: state.now }
    return fetch(mode)
  }
  const commits = []
  app.CommitQuestCatalog = async (id) => {
    commits.push(id)
    throw new Error('disk full')
  }
  await run.check('Pve', true, () => true)
  assert.deepEqual(commits, ['PvpSeason'])
  assert.deepEqual(before, state.cache)
  for (const id of modeIDs) {
    assert.equal(state.displayed[id].status, 'failed')
    assert.equal(state.displayed[id].data, 'catalog-' + id)
    assert.equal(state.displayed[id].at, before[id].UpdatedAt)
  }
})

test('one broken cache is isolated and does not affect the other modes', async () => {
  const { state, build } = fixture()
  for (const mode of modeIDs) state.cache[mode] = { Mode: mode, UpdatedAt: state.now }
  state.cache.Pve.Mode = 'PvpSeason'
  const run = build()
  await run.load()
  assert.equal(state.displayed.Pve.status, 'invalid')
  await run.check('Regular', false, () => true)
  assert.deepEqual(state.calls, ['Pve'])
  assert.equal(state.displayed.Pve.status, 'updated')
})

test('checks do not overlap and no new download starts during a raid', async () => {
  const { state, build } = fixture()
  const run = build()
  await run.load()
  let playing = false
  const check = () => run.check('Pve', true, () => !playing)
  const first = check()
  const concurrent = check()
  playing = true
  await Promise.all([first, concurrent])
  await check()
  assert.deepEqual(state.calls, ['Pve'])
  playing = false
  await run.check('Regular', false, () => true)
  assert.deepEqual(state.calls, ['Pve', 'Regular', 'PvpSeason'])
})
