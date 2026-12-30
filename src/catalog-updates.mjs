export const modeIDs = ['Regular', 'Pve', 'PvpSeason']
const day = 24 * 60 * 60 * 1000
function recent(at, now, period) {
  return at !== undefined && now >= at && now - at < period
}

// Keep downloads outside the raid loop. One failing feed must not replace the
// last good catalog or prevent the other modes from updating.
export function catalogUpdates(app, decode, publish, now = Date.now) {
  const updated = new Map()
  const failed = new Map()
  let busy = false
  let loaded = false
  let closed = false

  async function load() {
    if (loaded || busy || closed) return
    busy = true
    for (const mode of modeIDs) {
      try {
        const snapshot = await app.CachedQuestCatalog(mode)
        if (closed) return
        if (snapshot) {
          const data = decode(snapshot, mode)
          updated.set(mode, snapshot.UpdatedAt)
          publish(mode, { data, at: snapshot.UpdatedAt, status: 'cached' })
        }
      } catch {
        if (!closed) publish(mode, { status: 'invalid' })
      }
    }
    busy = false
    loaded = true
  }

  async function check(first, manual, allowed) {
    if (!loaded || closed || busy || !allowed()) return
    busy = true
    try {
      const order = [first, ...modeIDs.filter((m) => m !== first)]
      for (const mode of order) {
        if (closed || !allowed()) break
        const time = now()
        if (
          !manual &&
          (recent(updated.get(mode), time, day) || recent(failed.get(mode), time, day / 24))
        )
          continue
        publish(mode, { status: 'fetching' })
        try {
          const snapshot = await app.FetchQuestCatalog(mode)
          if (closed) return
          const data = decode(snapshot, mode)
          await app.CommitQuestCatalog(mode, snapshot.Token)
          if (closed) return
          updated.set(mode, snapshot.UpdatedAt)
          failed.delete(mode)
          publish(mode, { data, at: snapshot.UpdatedAt, status: 'updated' })
        } catch {
          failed.set(mode, now())
          if (!closed) publish(mode, { status: 'failed' })
        }
      }
    } finally {
      busy = false
    }
  }
  return {
    load,
    check,
    close: () => {
      closed = true
    },
  }
}
