import {
  t,
  locale,
  preference,
  preferenceKey,
  languageName,
  resolveLanguage,
  systemLanguage,
  localizeError,
} from './i18n.mjs'
import { BindingInfo, CleanupSettings, InsertInterval, printWarning } from './screenshots.jsx'
import {
  outcomes,
  defaultLabel,
  validDefault,
  recordDefault,
  resolveRaids,
  outcomeOf,
} from './outcomes.mjs'
import { useUpdates, UpdateSettings, UpdatePrompt } from './update.jsx'
import { useCatalogs, CatalogSettings } from './catalog-settings.jsx'
import React, { useEffect, useRef, useState, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertTriangle,
  History,
  LayoutDashboard,
  Flame,
  ChartNoAxesColumn,
  Timer,
  Flag,
  Layers,
  Search,
  Maximize,
  Minimize,
  FolderOpen,
  Route,
  X,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  Settings2,
  RotateCcw,
  MapPinned,
  Camera,
  MousePointer2,
  Navigation,
  Info,
  Upload,
} from 'lucide-react'
import { MapView, types, RoutePreview } from './map.jsx'
import { useOCR, OCRSettings, CombatReport } from './ocr.jsx'
import { Diagnostics } from './diagnostics.jsx'
import { shownExits, ocrPreferences } from './ocr.mjs'
import { raidStats } from './report.mjs'
import { dashboard, recommendations } from './hq.mjs'
import { Headquarters, HeatPanel } from './hq.jsx'
import './report.css'
import { mergeChanges, modes, questsFor, withCallouts, nearest, startSeason } from './journal.mjs'
import { DisplayOptions, Profile, QuestPanel, Nearby } from './journal.jsx'
import { consumedPacking, proximity, toHide, updateHidden } from './supplies.mjs'
import otherPoints from './other-points.json'
import customs from './points.json'
import { level, normal, fits, locations, floorName } from './geo.mjs'
import './style.css'
import './journal.css'

const native = window.go?.main?.App
const runtime = window.runtime
const roles = { pmc: t('ЧВК', 'PMC'), scav: t('Дикий', 'Scav') }
function Outcome({ run, manual, change }) {
  const logged = outcomes[run.Outcome]
  const fromScreen = run.OutcomeSource === 'ocr'
  const fallback = outcomes[run.DefaultOutcome]
  const value = outcomeOf(run, manual)
  return (
    <label className={'outcome ' + value}>
      <select
        aria-label={t('Исход рейда · ', 'Raid outcome · ') + timeLabel(run.Start)}
        value={manual || ''}
        onChange={(e) => change(run.Start, e.target.value)}
      >
        <option value="">
          {logged
            ? logged + (fromScreen ? ' · OCR' : t(' · из лога', ' · from log'))
            : fallback
              ? fallback + ' *'
              : t('Не указан', 'Unknown')}
        </option>
        {Object.entries(outcomes).map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </select>
      <small>
        {manual
          ? t('Вручную', 'Set manually')
          : logged
            ? fromScreen
              ? t('С экрана EFT · OCR', 'EFT screen · OCR')
              : t('Подтверждено игрой', 'Confirmed by game')
            : fallback
              ? defaultLabel
              : t('Нет записи в логе', 'No log entry')}
      </small>
    </label>
  )
}
const emptyPoints = []
function RaidReport({ run, manual, change, close, review, home }) {
  const ref = useRef(null)
  React.useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const location = locations[run.Map]
  const pts = run.Points || emptyPoints
  const stats = raidStats(run)
  const landmarks = useMemo(
    () =>
      location ? withCallouts(run.Map === 'customs' ? customs : otherPoints[run.Map], run.Map) : [],
    [location, run.Map],
  )
  const place = (point) => {
    const near = nearest(landmarks, { x: point.X, z: point.Z })[0]
    return near
      ? near.title + ' · ' + Math.round(near.distance) + t(' м', ' m')
      : t('Нет ориентира', 'No landmark')
  }
  const canReview = !!location && pts.length > 0
  return (
    <dialog
      className="report"
      ref={ref}
      aria-label={t('Итоги рейда', 'Raid summary')}
      onCancel={close}
    >
      <div className="reportTop">
        <div>
          <div className="reportLabel">
            <ChartNoAxesColumn size={17} />
            {t('Итоги рейда', 'Raid summary')}
          </div>
          <h2>{location?.title || t('Неизвестная локация', 'Unknown location')}</h2>
          <div className="reportMeta">
            {[
              roles[run.Side],
              modes[run.Mode],
              dayLabel(run.Start),
              timeLabel(run.Start) + (stats.duration === '—' ? '' : ' – ' + timeLabel(run.End)),
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <Outcome run={run} manual={manual} change={change} />
        <button title={t('Закрыть итоги', 'Close summary')} onClick={close}>
          <X size={20} />
        </button>
      </div>
      <div className="reportBody">
        <div className="reportMap">
          {location && <RoutePreview location={location} points={pts} />}
          {!canReview && (
            <span>
              {location
                ? t('Снимков за этот рейд нет', 'No screenshots for this raid')
                : t('Карта недоступна', 'Map unavailable')}
            </span>
          )}
          {location && (
            <small>{location.file ? '© Shebuka · ' : '© '}tarkov.dev · CC BY-NC-SA 4.0</small>
          )}
        </div>
        <div className="reportData">
          <div>
            <Timer />
            {t('Время в рейде', 'Raid duration')}
            <strong>{stats.duration}</strong>
          </div>
          <div
            title={t(
              'Сумма расстояний по прямой между соседними точками на карте',
              'Sum of straight-line distances between consecutive points',
            )}
          >
            <Route />
            {t('Путь по снимкам', 'Route distance')}
            <strong>{stats.distance}</strong>
          </div>
          <div>
            <Camera />
            {t('Снимки', 'Screenshots')}
            <strong>{stats.count}</strong>
          </div>
          {canReview ? (
            <div className="reportPlaces">
              {pts.length > 1 && (
                <div>
                  <small>{t('Первый снимок', 'First screenshot')}</small>
                  {place(pts[0])}
                </div>
              )}
              <div>
                <small>
                  {pts.length > 1
                    ? t('Последний снимок', 'Last screenshot')
                    : t('Ближайший ориентир', 'Nearest landmark')}
                </small>
                {place(pts.at(-1))}
              </div>
            </div>
          ) : (
            <p>
              {t(
                'Для записи маршрута используй встроенную команду снимка экрана EFT.',
                'Use the in-game EFT screenshot action to record a point on your route.',
              )}
            </p>
          )}
        </div>
      </div>
      <CombatReport data={run.OCR} />
      <div className="reportActions">
        <button onClick={close}>
          {home ? t('В штаб', 'Back to HQ') : t('К карте', 'Back to map')}
        </button>
        {canReview && (
          <button className="reportReview" onClick={() => review(run)}>
            <Route size={17} />
            {t('Разобрать маршрут', 'Review route')}
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    </dialog>
  )
}
const initial = {
  questAlerts: true,
  questRadius: 50,
  report: true,
  exit: true,
  quest: true,
  key: false,
  loot: false,
  label: true,
  path: true,
  nearby: true,
  alerts: true,
  ping: true,
  autoSide: true,
}
const format = (n) => (Number.isFinite(n) ? n.toFixed(1) : '—')
function useStored(key, fallback) {
  const [value, set] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key))
      if (key === 'layers-v2' && !saved)
        return { ...initial, ...JSON.parse(localStorage.getItem('layers-v1')), quest: true }
      if (key === 'layers-v2') return { ...initial, ...saved }
      return saved ?? fallback
    } catch {
      return fallback
    }
  })
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value))
  }, [value])
  return [value, set]
}
function Logo() {
  return <img src="/azimut.svg" width="38" height="38" alt="" />
}
const timeLabel = (at) =>
  new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
const dayLabel = (at) =>
  new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
const logLabels = {
  ready: t('Логи подключены', 'Logs connected'),
  missing: t('Папка логов не найдена', 'Logs folder not found'),
  error: t('Ошибка чтения логов', 'Unable to read logs'),
  waiting: t('Ожидание запуска EFT', 'Waiting for EFT'),
  starting: t('Поиск логов', 'Looking for logs'),
  browser: t('Доступно в Azimut.exe', 'Available in Azimut.exe'),
}
function App() {
  const api = useRef(null)
  const [panel, setPanel] = useState('')
  const [query, setQuery] = useState('')
  const [selected, select] = useState(null)
  const [status, setStatus] = useState({ State: native ? 'starting' : 'browser', Folder: '' })
  const [filters, setFilters] = useStored('layers-v2', initial)
  const [book, setBook] = useStored('quests-v1', {})
  const [packing, setPacking] = useStored('quest-packing-v1', {})
  const [hiddenByProfile, setHiddenByProfile] = useStored('quest-hidden-supplies-v1', {})
  const [lastHidden, setLastHidden] = useState(null)
  const [objectiveProgress, saveObjectives] = useStored('quest-objectives-v1', {})
  const [autoCatalogs, setAutoCatalogs] = useStored('quest-auto-update', true)
  const [modeChoice, setModeChoice] = useStored('mode-choice', 'auto')
  const [detected, detect] = useState('')
  const [banner, setBanner] = useState(null)
  const bannerTimer = useRef()
  const [preferredSide, setPreferredSide] = useStored('side', 'pmc')
  const [manualSide, overrideSide] = useState(null)
  const [floorMode, setFloor] = useState('auto')
  const [logs, setLogs] = useState({ State: native ? 'starting' : 'browser', Folder: '' })
  const [routes, setHistory] = useState([])
  const [loggedRaids, setLogRaids] = useState([])
  const [firstRun, setFirstRun] = useState(0)
  const [outsideAt, setOutsideAt] = useState(0)
  const [hideEarlier, setHideEarlier] = useStored('hide-earlier-raids', true)
  const [fallback, setFallback] = useStored('default-raid-outcome', 'Killed')
  const fallbackRef = useRef(fallback)
  fallbackRef.current = validDefault(fallback)
  const [defaults, setDefaults] = useStored('raid-defaults-v1', {})
  const { history, logRaids, resolve } = useMemo(
    () => resolveRaids(routes, loggedRaids, defaults, hideEarlier ? firstRun : 0),
    [routes, loggedRaids, defaults, hideEarlier, firstRun],
  )
  const [home, setHome] = useState(true)
  const [period, setPeriod] = useState('today')
  const [kind, setKind] = useState('visits')
  const [heatMap, setHeatMap] = useState('')
  const [heat, setHeat] = useState(false)
  const [report, setReport] = useState(null)
  const reportEnabled = useRef(filters.report)
  reportEnabled.current = filters.report
  const [resultsByRaid, setResultsByRaid] = useStored('raid-outcomes-v1', {})
  const markResult = (start, value) =>
    setResultsByRaid((old) => {
      const updated = { ...old }
      if (value) updated[start] = value
      else delete updated[start]
      return updated
    })
  const [cleanup, setCleanup] = useState(null)
  const [binding, setBinding] = useState(null)
  const warnedBinding = useRef('')
  const [autoInsert, setAutoInsert] = useState(null)
  const [interval, setIntervalRange] = useState(null)
  const [deadline, setDeadline] = useState(0)
  const [changingInsert, setChangingInsert] = useState(false)
  const [raid, setRaid] = useState(null)
  const [savedRecognition, setRecognition] = useStored('ocr-v1', ocrPreferences())
  const recognition = ocrPreferences(savedRecognition)
  const ocr = useOCR(native, runtime, recognition, (run) => {
    setReport((current) => (current?.Start === run.Start ? run : current))
    setHistory((current) =>
      [run, ...current.filter((r) => r.Start !== run.Start)].sort((a, b) => b.Start - a.Start),
    )
    setLogRaids((current) => current.filter((r) => r.Start !== run.Start))
  })
  const update = useUpdates(native)
  const [archive, setArchive] = useState(null)
  const detectedSide = (raid || archive)?.Side
  const autoSide = filters.autoSide && roles[detectedSide] ? detectedSide : null
  const side = autoSide ? manualSide || autoSide : preferredSide
  const setSide = (value) => {
    if (autoSide) overrideSide(value === autoSide ? null : value)
    else setPreferredSide(value)
  }
  const [frame, setFrame] = useState(0)
  const [mapId, setMapId] = useState('customs')
  const mapRef = useRef('customs')
  const location = locations[mapId] || locations.customs
  const preferred = raid?.Mode || (modeChoice === 'auto' ? detected : modeChoice)
  const mode = Object.hasOwn(modes, preferred) ? preferred : 'Regular'
  const catalogs = useCatalogs(native, mode, !!raid, autoCatalogs)
  const packingId = mode === 'PvpSeason' ? mode + '-' + (book.seasonStart || 0) : mode
  const marks = packing[packingId] || {}
  const hidden = hiddenByProfile[packingId]
  useEffect(() => {
    if (!lastHidden) return
    const timer = setTimeout(() => setLastHidden(null), 7000)
    return () => clearTimeout(timer)
  }, [lastHidden])
  const changeHidden = (rows, hide) => {
    setHiddenByProfile((prev) => ({
      ...prev,
      [packingId]: updateHidden(prev[packingId], rows, hide),
    }))
    setLastHidden(hide ? { profile: packingId, row: rows[0], previous: hidden } : null)
  }
  const visibility = {
    hidden,
    recent: lastHidden?.profile === packingId ? lastHidden.row : null,
    undo: () => {
      setHiddenByProfile((prev) => ({ ...prev, [packingId]: lastHidden.previous }))
      setLastHidden(null)
    },
    hide: (event, row) => {
      event.preventDefault()
      changeHidden([toHide(row, marks, event.shiftKey)], true)
    },
    restore: (rows) => changeHidden(rows, false),
  }
  const savePacking = (changes) =>
    setPacking((prev) => ({ ...prev, [packingId]: { ...prev[packingId], ...changes } }))
  const progress = objectiveProgress[packingId]
  const quests = useMemo(
    () => questsFor(book[mode], mapId, progress, catalogs.data),
    [book, mode, mapId, progress, catalogs.data],
  )
  const onProgress = (questId, objectiveId, value) => {
    const quest = quests.find((q) => q.id === questId)
    const objective = quest?.objectives.find((o) => o.id === objectiveId)
    if (!objective || quest.status !== 'active' || !Number.isSafeInteger(value)) return
    const next = Math.max(0, Math.min(objective.count, value))
    const changes = consumedPacking(quest, objectiveId, next, marks, quests)
    if (Object.keys(changes).length) savePacking(changes)
    saveObjectives((all) => {
      const current = { ...all[packingId] }
      const key = questId + ':' + objectiveId
      if (next) current[key] = next
      else delete current[key]
      return { ...all, [packingId]: current }
    })
  }
  const base = useMemo(
    () => withCallouts(mapId === 'customs' ? customs : otherPoints[mapId], mapId),
    [mapId],
  )
  const points = useMemo(
    () => [...base, ...quests.filter((q) => q.status === 'active').flatMap((q) => q.targets)],
    [base, quests],
  )
  const past = history.filter((run) => !run.Mode || run.Mode === mode)
  const switchMode = (value) => {
    setModeChoice(value)
    if (archive) reset()
    select(null)
  }
  const toggleLayer = (key) => {
    if (key === 'autoSide') overrideSide(null)
    if (selected?.type === key) select(null)
    setFilters((v) => ({ ...v, [key]: !v[key] }))
  }
  const mark = (id, status) =>
    setBook((prev) => {
      const updated = { ...prev[mode] }
      const record = updated[id]
      if (status)
        updated[id] = {
          status,
          manual: true,
          at: Date.now(),
          log: record?.manual ? record.log : record,
        }
      else if (record?.log) updated[id] = record.log
      else delete updated[id]
      return { ...prev, [mode]: updated }
    })
  const floors = [
    location.base,
    ...location.layers.filter((l) => l.group || !location.file).map((l) => l.n),
  ].sort((a, b) => a - b)
  const [route, setRoute] = useState([])
  const [now, setNow] = useState(Date.now)
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const stats = useMemo(
    () => dashboard(history, logRaids, resultsByRaid, mode, period, midnight),
    [history, logRaids, resultsByRaid, mode, period, midnight],
  )
  const ranks = useMemo(() => recommendations(quests, hidden), [quests, hidden])
  const heatPoints = stats.byMap.get(mapId)?.[kind] || emptyPoints
  const [follow, setFollow] = useState(false)
  const [full, setFull] = useState(false)
  const [cursor, setCursor] = useState(null)
  const [notice, notify] = useState('')
  const msgTimer = useRef(null)
  const input = useRef()
  const current = archive ? frame : route.length - 1
  const position = route[current]
  const [nearQuest, setNearQuest] = useState(null)
  const zone = useRef(new Set())
  const processed = useRef(null)
  const proximityTimer = useRef()
  useEffect(() => {
    zone.current = new Set()
    setNearQuest(null)
    return () => clearTimeout(proximityTimer.current)
  }, [raid?.Start, raid?.Side, mode, mapId, filters.questAlerts, filters.questRadius, points])
  useEffect(() => {
    if (!position?.live || processed.current === position) return
    processed.current = position
    if (!filters.questAlerts || !raid || raid.Map !== mapId || raid.Side === 'scav' || archive)
      return
    const result = proximity(
      points.filter((p) => p.type === 'quest'),
      position,
      zone.current,
      filters.questRadius,
    )
    zone.current = result.inside
    if (!result.alerts.length) {
      if (!result.inside.size) setNearQuest(null)
      return
    }
    setNearQuest(result.alerts)
    clearTimeout(proximityTimer.current)
    proximityTimer.current = setTimeout(() => setNearQuest(null), 8500)
  }, [position, points, raid, archive, mapId, filters.questAlerts, filters.questRadius])
  const nearby = useMemo(
    () => (filters.nearby ? nearest(base, position) : []),
    [base, position, filters.nearby],
  )
  const announce = (started, map) => {
    clearTimeout(bannerTimer.current)
    setBanner({ started, map })
    bannerTimer.current = setTimeout(() => setBanner(null), 4800)
  }
  const autoFloor = position ? level(position, location) : location.base
  const floor = floorMode === 'auto' ? autoFloor : floorMode
  const age = position ? Math.max(0, Math.floor((now - position.at) / 1000)) : 0
  const stale = !!position && (age >= 30 || position.imported)
  const toggle = (p) => setPanel((prev) => (prev === p ? '' : p))
  const message = (text) => {
    notify(localizeError(text))
    clearTimeout(msgTimer.current)
    msgTimer.current = setTimeout(() => notify(''), 5500)
  }
  const changeInsert = async (enabled) => {
    setChangingInsert(true)
    try {
      await native.SetAutoInsert(enabled)
      setAutoInsert(enabled)
      if (!enabled) setDeadline(0)
    } catch {
      message(
        t(
          'Не удалось изменить настройку автонажатия Insert',
          'Could not change automatic Insert settings',
        ),
      )
    } finally {
      setChangingInsert(false)
    }
  }
  const close = () => {
    setPanel('')
    select(null)
  }
  const reset = () => {
    setReport(null)
    setArchive(null)
    setRoute([])
    setFollow(false)
    setFloor('auto')
    close()
    api.current.fit()
  }
  const seek = (index) => {
    setFrame(Math.max(0, Math.min(route.length - 1, index)))
    setFloor('auto')
    close()
    api.current.map.closePopup()
  }
  useEffect(() => {
    if (!archive || panel) return
    const step = (e) => {
      if (
        e.altKey ||
        e.shiftKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target.closest?.('input,select,textarea,[contenteditable]')
      )
        return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation()
      seek(frame + (e.key === 'ArrowLeft' ? -1 : 1))
    }
    window.addEventListener('keydown', step, true)
    return () => window.removeEventListener('keydown', step, true)
  }, [archive, frame, panel])
  const toFix = (p, at) => ({ x: p.X, y: p.Y, z: p.Z, angle: p.Angle, at })
  const openRoute = (id, run = null, archived = false) => {
    setHome(false)
    setHeat(false)
    setReport(null)
    overrideSide(null)
    mapRef.current = id
    setMapId(id)
    setArchive(archived ? run : null)
    if (archived) setFrame(run.Points.length - 1)
    setRoute((run?.Points || []).map((p) => ({ ...toFix(p, p.At), imported: archived })))
    if (archived) setFilters((v) => ({ ...v, path: true }))
    setFollow(false)
    setFloor('auto')
    setQuery('')
    close()
    api.current?.fit()
  }
  const receive = (p) => {
    const fix = { ...toFix(p, Date.now()), live: true }
    const inside = fits(fix, locations[mapRef.current])
    setOutsideAt(inside ? 0 : p.At)
    if (!inside)
      return message(
        t(
          'Координаты вне выбранной карты. Проверь локацию.',
          'Coordinates are outside this map. Check the selected location.',
        ),
      )
    setHome(false)
    setArchive(null)
    setRoute((r) => [...(r.at(-1)?.imported ? [] : r.slice(-499)), fix])
    setNow(Date.now())
  }
  const openShots = async (e) => {
    const files = Array.from(e.target.files || []).sort((a, b) => a.lastModified - b.lastModified)
    e.target.value = ''
    if (!files.length || !native) return
    if (files.length > 500)
      return message(
        t('Выбери до 500 снимков одного рейда.', 'Choose up to 500 screenshots from one raid.'),
      )
    try {
      const fixes = await Promise.all(
        files.map(async (f) => ({
          ...toFix(await native.Parse(f.name), f.lastModified),
          imported: true,
        })),
      )
      if (!fixes.every((p) => fits(p, location)))
        return message(
          t(
            'Часть координат вне выбранной карты. Выбери снимки одного рейда.',
            'Some points are outside this map. Choose screenshots from a single raid.',
          ),
        )
      setHome(false)
      setArchive(null)
      setFollow(false)
      setFloor('auto')
      setRoute(fixes)
      if (fixes.length > 1) setFilters((v) => ({ ...v, path: true }))
      close()
      api.current.fit()
    } catch (err) {
      message(String(err))
    }
  }
  const fullscreen = async () => {
    if (native) {
      if (await runtime.WindowIsFullscreen()) {
        runtime.WindowUnfullscreen()
        setFull(false)
      } else {
        runtime.WindowFullscreen()
        setFull(true)
      }
    } else if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else await document.documentElement.requestFullscreen()
  }
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    const screen = () => setFull(Boolean(document.fullscreenElement))
    const key = (e) => {
      if (document.querySelector('dialog.report[open]')) return
      if (e.key === 'Escape') {
        close()
        if (native)
          runtime.WindowIsFullscreen().then((f) => {
            if (f) {
              runtime.WindowUnfullscreen()
              setFull(false)
            }
          })
      }
      if (e.key === 'F11') {
        e.preventDefault()
        fullscreen()
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setHome(false)
        setPanel('search')
        requestAnimationFrame(() => input.current?.focus())
      }
    }
    window.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', screen)
    const off = []
    if (native) {
      off.push(
        runtime.EventsOn('status', setStatus),
        runtime.EventsOn('cleanup', setCleanup),
        runtime.EventsOn('shotBinding', (value) => {
          setBinding(value)
          const warning = value?.PrintScreen ? printWarning(value) : ''
          if (warning && warning !== warnedBinding.current) message(warning)
          warnedBinding.current = warning
        }),
        runtime.EventsOn('autoInsert', setAutoInsert),
        runtime.EventsOn('insertInterval', setIntervalRange),
        runtime.EventsOn('firstRun', setFirstRun),
        runtime.EventsOn('nextInsert', (value) => {
          setNow(Date.now())
          setDeadline(value)
        }),
        runtime.EventsOn('logs', setLogs),
        runtime.EventsOn('mode', (value) => {
          detect(value)
          select(null)
        }),
        runtime.EventsOn('quests', (updates) => setBook((old) => mergeChanges(old, updates))),
        runtime.EventsOn('seasonStart', (at) => setBook((old) => startSeason(old, at))),
        runtime.EventsOn('raidSide', (Side) => setRaid((r) => (r ? { ...r, Side } : null))),
        runtime.EventsOn('idle', () => {
          setRaid(null)
          reset()
        }),
        runtime.EventsOn('history', (runs) => setHistory(runs || [])),
        runtime.EventsOn('logRaids', (runs) => setLogRaids(runs || [])),
        runtime.EventsOn('raid', (run) => {
          setHome(false)
          setHeat(false)
          setRaid(run)
          if (!locations[run.Map]) {
            reset()
            message(
              t(
                'Локация не распознана. Отметки приостановлены.',
                'Unknown location. Tracking paused.',
              ),
            )
            return
          }
          openRoute(run.Map, run)
          announce(true, run.Map)
        }),
        runtime.EventsOn('raidEnd', (run) => {
          const selectedDefault = fallbackRef.current
          setDefaults((previous) => recordDefault(previous, run, selectedDefault))
          setRaid(null)
          reset()
          setHome(true)
          setHeat(false)
          if (reportEnabled.current) {
            clearTimeout(bannerTimer.current)
            setBanner(null)
            setReport(run)
          } else announce(false, run.Map)
        }),
        runtime.EventsOn('shot', (p) => receive(p)),
        runtime.EventsOn('invalid', message),
      )
      native.Start().catch((e) => message(String(e)))
    }
    return () => {
      clearInterval(tick)
      clearTimeout(msgTimer.current)
      clearTimeout(bannerTimer.current)
      off.forEach((fn) => fn())
      window.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', screen)
    }
  }, [])
  useEffect(() => {
    api.current.stopFollowing = () => setFollow(false)
    api.current.locate = () => {
      if (position) {
        api.current.focus(position)
        setFollow(true)
        setFloor('auto')
        close()
      }
    }
  })
  useEffect(() => {
    if (archive?.Mode && archive.Mode !== mode) reset()
    if (
      selected?.type === 'quest' &&
      !points.some((p) => p.id === selected.id && p.objectiveId === selected.objectiveId)
    )
      select(null)
  }, [mode, points])
  const results =
    panel === 'search'
      ? points
          .filter((p) =>
            !query.trim()
              ? p.type === 'label'
              : normal(p.title + ' ' + (p.hint || '')).includes(normal(query)),
          )
          .slice(0, 60)
      : []
  function choose(p) {
    setHome(false)
    setPanel('')
    setQuery('')
    input.current.blur()
    setFollow(false)
    setFloor(p.type === 'label' ? location.base : level(p, location))
    select({ ...p })
    setFilters((v) => ({ ...v, [p.type]: true }))
    if (p.side && p.side !== 'shared') setSide(p.side)
  }
  function locateLock(id, p) {
    if (id === mapId) return choose(p)
    if (raid) return
    openRoute(id)
    setFloor(level(p, locations[id]))
    select(p)
    setFilters((v) => ({ ...v, key: true }))
  }
  const ready = status.State === 'ready'
  const statusText = {
    starting: t('Подключение', 'Connecting'),
    ready: t('Папка подключена', 'Folder connected'),
    missing: t('Папка не найдена', 'Folder not found'),
    error: t('Папка недоступна', 'Folder unavailable'),
    browser: t('Просмотр в браузере', 'Browser preview'),
  }[status.State]
  return (
    <main className={home ? 'inHQ' : archive ? 'reviewing' : ''}>
      <header>
        <div className="brand">
          <Logo />
          {t('АЗИМУТ', 'AZIMUT')}
        </div>
        {!raid && (
          <button
            className={'hqNav ' + (home ? 'active' : '')}
            title={t('Штаб', 'HQ')}
            aria-pressed={home}
            onClick={() => {
              reset()
              setHeat(false)
              setHome(true)
            }}
          >
            <LayoutDashboard size={17} />
            <span>{t('Штаб', 'HQ')}</span>
          </button>
        )}
        {home ? (
          <button
            className="hqNav"
            title={t('Открыть карту', 'Open map')}
            onClick={() => {
              close()
              setHome(false)
            }}
          >
            <MapPinned size={18} />
            {t('Карта', 'Map')}
          </button>
        ) : (
          <button
            className="mapName"
            disabled={!!raid}
            title={
              raid
                ? t('Карта текущего рейда', 'Current raid map')
                : t('Выбрать локацию', 'Choose location')
            }
            onClick={() => toggle('maps')}
          >
            <MapPinned size={18} />
            <span>
              {raid?.Map === 'unknown' ? t('Неизвестная карта', 'Unknown map') : location.title}
            </span>
            {raid ? <i className="dot ready" /> : <ChevronDown size={14} />}
          </button>
        )}
        <div className="search">
          <Search size={17} />
          <input
            ref={input}
            value={query}
            placeholder={t('Найти на карте', 'Search this map')}
            onChange={(e) => {
              setQuery(e.target.value)
              setPanel('search')
            }}
            onFocus={() => setPanel('search')}
            onClick={() => setPanel('search')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length) choose(results[0])
              if (e.key === 'Escape') input.current.blur()
            }}
          />
          {query ? (
            <button title={t('Очистить поиск', 'Clear search')} onClick={() => setQuery('')}>
              <X size={15} />
            </button>
          ) : (
            <kbd>Ctrl F</kbd>
          )}
          {panel === 'search' && (
            <div className="results surface">
              {results.length === 0 && <p>{t('Ничего не найдено', 'No results')}</p>}
              {results.map((p, i) => {
                const [label, Icon, color] = types[p.type]
                return (
                  <button key={i} onClick={() => choose(p)}>
                    <Icon size={16} color={color} />
                    <span>{p.title}</span>
                    <small>
                      {p.side === 'scav'
                        ? t('Дикий', 'Scav')
                        : p.side === 'pmc'
                          ? t('ЧВК', 'PMC')
                          : label}
                    </small>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="headerTools">
          <button
            title={t('Задания', 'Quests')}
            className={'historyBtn ' + (panel === 'quests' || panel === 'plan' ? 'gold' : '')}
            onClick={() => {
              select(null)
              if (panel === 'plan') close()
              else toggle('quests')
            }}
          >
            <Flag size={17} />
            <span>{t('Задания', 'Quests')}</span>
          </button>
          <button
            title={t('История рейдов', 'Raid history')}
            className={'historyBtn ' + (panel === 'history' || archive ? 'gold' : '')}
            onClick={() => toggle('history')}
          >
            <History size={17} />
            <span>{t('История', 'History')}</span>
          </button>
          <button
            title={t('Настройки и снимки', 'Settings and screenshots')}
            className={panel === 'settings' ? 'gold' : ''}
            onClick={() => toggle('settings')}
          >
            <Settings2 />
          </button>
          <button title={t('Полный экран (F11)', 'Full screen (F11)')} onClick={fullscreen}>
            {full ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </header>
      <section className="canvas">
        {home && (
          <Headquarters
            marks={marks}
            visibility={visibility}
            savePacking={savePacking}
            {...{
              stats,
              ranks,
              period,
              setPeriod,
              kind,
              setKind,
              heatMap,
              setHeatMap,
              midnight,
              roles,
              outcomes,
            }}
            activeCount={quests.filter((q) => q.status === 'active').length}
            results={resultsByRaid}
            profile={<Profile value={modeChoice} detected={detected} onChange={switchMode} />}
            showReport={(r) => {
              close()
              setReport(r)
            }}
            openQuests={() => setPanel('quests')}
            plan={(id) => {
              openRoute(id)
              setFilters((v) => ({ ...v, quest: true }))
              setPanel('plan')
            }}
            openHeat={(id) => {
              openRoute(id)
              setHeat(true)
            }}
          />
        )}
        <MapView
          key={mapId}
          onProgress={onProgress}
          profileKey={packingId}
          heatPoints={heat ? heatPoints : null}
          liveExits={shownExits(ocr.snapshot, raid, mapId, side, archive)}
          onChooseExit={choose}
          {...{
            location,
            points,
            api,
            filters,
            side,
            floor,
            route,
            current,
            follow,
            stale,
            selected,
            nearby,
          }}
          onSeek={archive ? seek : null}
          onMove={setCursor}
          onBackground={close}
        />
        <div className="leftCorner">
          <button
            className={'surface layers ' + (panel === 'layers' ? 'gold' : '')}
            onClick={() => toggle('layers')}
          >
            <Layers size={17} />
            {t('Слои', 'Layers')}
            <ChevronDown size={14} />
          </button>
          {points.some((p) => p.type === 'exit') && (
            <div className="surface switch">
              {['pmc', 'scav'].map((s) => (
                <button
                  key={s}
                  onClick={() => setSide(s)}
                  aria-pressed={side === s}
                  title={
                    detectedSide === s
                      ? t('Роль в этом рейде по логам', 'Role detected from the raid log')
                      : t('Показать выходы для ', 'Show extracts for ') +
                        (s === 'pmc' ? t('ЧВК', 'PMC') : t('Дикого', 'Scav'))
                  }
                  className={side === s ? 'chosen' : ''}
                >
                  {roles[s]}
                  {s === detectedSide && <i className="dot ready" aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
          <Profile
            value={modeChoice}
            detected={detected}
            locked={raid?.Mode}
            onChange={switchMode}
          />
        </div>
        {floors.length > 1 && (
          <div className="rightCorner surface switch" aria-label={t('Этаж', 'Floor')}>
            <small>{mapId === 'icebreaker' ? t('ПАЛУБА', 'DECK') : t('ЭТАЖ', 'FLOOR')}</small>
            {['auto', ...floors].map((n) => (
              <button
                key={n}
                className={
                  n === floorMode ? 'chosen' : floorMode === 'auto' && n === floor ? 'gold' : ''
                }
                onClick={() => setFloor(n)}
              >
                {n === 'auto' ? t('Авто', 'Auto') : floorName(n, location)}
              </button>
            ))}
          </div>
        )}
        {!home && heat && !panel && (
          <HeatPanel
            {...{ kind, setKind, period, setPeriod }}
            points={heatPoints}
            hide={() => setHeat(false)}
          />
        )}
        {(panel === 'quests' || panel === 'plan') && (
          <QuestPanel
            key={packingId + panel}
            onProgress={onProgress}
            {...{ marks, raid, home, visibility }}
            save={savePacking}
            locate={locateLock}
            planned={panel === 'plan'}
            {...{ mode, quests, location, choose, close }}
            profile={book[mode]}
            seasonStart={mode === 'PvpSeason' && book.seasonStart}
            onChange={mark}
            visible={filters.quest}
            show={() => toggleLayer('quest')}
          />
        )}
        {!panel && <Nearby items={nearby} position={position} choose={choose} />}
        {panel === 'maps' && (
          <aside className="surface mapList">
            <div className="panelTitle">
              {t('Локации', 'Locations')}
              <button onClick={close}>
                <X size={16} />
              </button>
            </div>
            {Object.values(locations).map((l) => (
              <button
                key={l.id}
                className={'row ' + (l.id === mapId ? 'gold' : '')}
                onClick={() => openRoute(l.id)}
              >
                {l.title}
                {l.id === mapId && <Check size={15} />}
              </button>
            ))}
          </aside>
        )}
        {panel === 'history' && (
          <aside className="surface settings archive">
            <div className="panelTitle">
              {t('История рейдов ·', 'Raid history ·')} {modes[mode]}
              <button onClick={close}>
                <X size={17} />
              </button>
            </div>
            {raid && (
              <p>
                {t(
                  'Открыть архив можно после окончания текущего рейда.',
                  'You can review past raids after this raid ends.',
                )}
              </p>
            )}
            {past.length === 0 && (
              <p>
                {t(
                  'Здесь появятся рейды с маршрутом или распознанными итогами.',
                  'Raids with a route or recognized results will appear here.',
                )}
              </p>
            )}
            {past.map((run) => (
              <div key={run.Start} className="historyRow">
                <button
                  className={'past ' + (archive?.Start === run.Start ? 'current' : '')}
                  disabled={!!raid || (!!run.Points?.length && !locations[run.Map])}
                  onClick={() => {
                    if (run.Points?.length) openRoute(run.Map, run, true)
                    else {
                      close()
                      setReport(run)
                    }
                  }}
                >
                  <Route size={19} />
                  <span>
                    <strong>
                      {locations[run.Map]?.title || t('Неизвестная карта', 'Unknown map')}
                      {roles[run.Side] ? ' · ' + roles[run.Side] : ''}
                    </strong>
                    <small>
                      {dayLabel(run.Start)} · {timeLabel(run.Start)}
                      {run.End ? ' – ' + timeLabel(run.End) : ''}
                      {' · ' + (modes[run.Mode] || t('без режима', 'unknown mode'))}
                    </small>
                  </span>
                  <b title={t('Число снимков', 'Screenshot count')}>{run.Points?.length || 0}</b>
                </button>
                <Outcome run={run} manual={resultsByRaid[run.Start]} change={markResult} />
                <button
                  title={t('Итоги рейда', 'Raid summary')}
                  disabled={!!raid}
                  onClick={() => {
                    close()
                    setReport(run)
                  }}
                >
                  <ChartNoAxesColumn size={18} />
                </button>
              </div>
            ))}
            <p>
              {t(
                'Число рядом с рейдом показывает количество снимков. Звёздочка означает исход по умолчанию. Первый пункт сбрасывает ручную отметку.',
                'The number is the screenshot count. A star marks a default outcome. Choose the first option to clear a manual correction.',
              )}
            </p>
          </aside>
        )}
        {panel === 'layers' && (
          <aside className="surface layerBox">
            <div className="panelTitle">
              {t('Слои карты', 'Map layers')}
              <button onClick={close}>
                <X size={16} />
              </button>
            </div>
            <button
              className="row"
              aria-pressed={heat}
              onClick={() => {
                setHeat(!heat)
                close()
              }}
            >
              <Flame size={17} color="#ff935c" />
              {t('Тепловая карта', 'Heatmap')}
              <i className={heat ? 'checked' : ''}>{heat && <Check size={14} strokeWidth={3} />}</i>
            </button>
            {Object.entries({ ...types, path: [t('Маршрут', 'Route'), Route, '#ffb854'] })
              .filter(([k]) => k === 'path' || points.some((p) => p.type === k))
              .map(([k, [label, Icon, color]]) => (
                <button className="row" key={k} onClick={() => toggleLayer(k)}>
                  <Icon size={17} color={color} />
                  {label}
                  <i className={filters[k] ? 'checked' : ''}>
                    {filters[k] && <Check size={14} strokeWidth={3} />}
                  </i>
                </button>
              ))}
            <p>
              {mapId === 'customs'
                ? t(
                    'Ключи и контейнеры показаны для выбранного этажа. Доступность выходов проверяй в игре.',
                    'Keys and containers are shown for the selected floor. Check extract availability in the game.',
                  )
                : t(
                    'Справочные слои зависят от локации. Доступность выходов проверяй в игре.',
                    'Available layers vary by location. Check extract availability in the game.',
                  )}
            </p>
          </aside>
        )}
        {panel === 'settings' && (
          <aside className="surface settings">
            <div className="panelTitle">
              {t('Настройки', 'Settings')}
              <button onClick={close}>
                <X size={17} />
              </button>
            </div>
            <UpdateSettings update={update} raid={!!raid} />
            <CatalogSettings
              catalogs={catalogs}
              mode={mode}
              automatic={autoCatalogs}
              setAutomatic={setAutoCatalogs}
              raid={!!raid}
            />
            {native?.Diagnostics && (
              <Diagnostics
                app={native}
                version={update.version}
                outsideAt={outsideAt}
                folder={status.Folder}
              />
            )}
            {native?.ConfigureOCR && (
              <OCRSettings value={recognition} change={setRecognition} status={ocr} />
            )}

            <label className="kitMap language">
              {t('Язык', 'Language')}
              <select
                value={preference}
                disabled={!!raid}
                onChange={(e) => {
                  try {
                    localStorage.setItem(preferenceKey, e.target.value)
                    window.location.reload()
                  } catch {
                    message(t('Не удалось сохранить язык', 'Could not save language'))
                  }
                }}
              >
                <option value="system">
                  {t('Системный', 'System')} · {languageName[resolveLanguage(systemLanguage)]}
                </option>
                <option value="en">English</option>
                <option value="ru">Русский</option>
              </select>
            </label>
            {raid && (
              <p>
                {t(
                  'Сменить язык можно между рейдами.',
                  'You can change the language between raids.',
                )}
              </p>
            )}
            <hr />
            <button
              type="button"
              className="row"
              role="switch"
              aria-checked={hideEarlier}
              onClick={() => {
                if (!hideEarlier && archive && archive.End < firstRun) reset()
                setHideEarlier(!hideEarlier)
              }}
            >
              {t('Скрывать рейды до первого запуска', 'Hide raids before first launch')}
              <i className={hideEarlier ? 'checked' : ''}>
                {hideEarlier && <Check size={14} strokeWidth={3} />}
              </i>
            </button>
            <p>
              {t(
                'Исключает старые рейды из истории, статистики и тепловой карты. Данные остаются на диске.',
                'Excludes older raids from History, stats and the heatmap. Saved data stays on disk.',
              )}
              {firstRun > 0 && (
                <>
                  {' '}
                  {t('Первый запуск', 'First launch')} ·{' '}
                  {new Date(firstRun).toLocaleString(locale, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </>
              )}
            </p>
            <label className="kitMap defaultOutcome">
              {t('Исход, если не определён', 'Fallback raid outcome')}
              <select value={validDefault(fallback)} onChange={(e) => setFallback(e.target.value)}>
                {Object.entries(outcomes).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
                <option value="">{t('Не указан', 'Unknown')}</option>
              </select>
            </label>
            <p>
              {t(
                'Для новых рейдов. Ручная отметка важнее лога, лог важнее OCR. Если данных нет, в статистике используется отметка со звёздочкой.',
                'For new raids, manual choices take priority over logs, then OCR. Starred defaults count toward stats when no other outcome is available.',
              )}
            </p>
            <hr />
            <BindingInfo binding={binding} />
            <CleanupSettings
              mode={cleanup}
              save={async (mode) => {
                await native.SetCleanup(mode)
                setCleanup(mode)
              }}
            />
            <hr />
            <button
              type="button"
              className="row"
              role="switch"
              aria-checked={!!autoInsert}
              disabled={autoInsert === null || changingInsert || (!autoInsert && !binding?.Insert)}
              onClick={() => changeInsert(!autoInsert)}
            >
              {t('Автообновление по Insert', 'Automatic Insert')}
              <i className={autoInsert ? 'checked' : ''}>
                {autoInsert && <Check size={14} strokeWidth={3} />}
              </i>
            </button>
            {!binding?.Insert && (
              <p className="insertWarning">
                {t(
                  'Автонажатие приостановлено. Для него нужна отдельная клавиша Insert в настройках снимка EFT.',
                  'Automatic input is paused. Bind Insert by itself to the EFT screenshot action to use it.',
                )}
              </p>
            )}
            <p>
              {t(
                'Только в рейде с активным окном EFT. Первое нажатие через 5–13 с.',
                'Only during a raid while EFT is in focus. First press after 5–13 seconds.',
              )}
            </p>
            {interval && (
              <InsertInterval
                value={interval}
                save={async (min, max) => {
                  await native.SetInsertInterval(min, max)
                  setIntervalRange({ Min: min, Max: max })
                }}
              />
            )}
            <p className="insertWarning">
              {t(
                'Steam запрещает игровые макросы (п. 4.C). Автонажатия могут привести к ограничению аккаунта. Для Steam используй ручной Insert.',
                'Steam prohibits gameplay macros (section 4.C). Automatic key presses may result in account restrictions. On Steam, press Insert manually.',
              )}
            </p>
            <hr />
            <b>{t('На карте', 'Map display')}</b>
            <DisplayOptions filters={filters} onToggle={toggleLayer} />
            {filters.questAlerts && (
              <label className="kitMap">
                {t('Радиус уведомления', 'Alert radius')}
                <select
                  value={filters.questRadius}
                  onChange={(e) =>
                    setFilters((v) => ({ ...v, questRadius: Number(e.target.value) }))
                  }
                >
                  {[25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} {t('м', 'm')}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <hr />
            <b>{logLabels[logs.State]}</b>
            <p className="path">
              {logs.Folder ||
                t(
                  'Запусти приложение для подключения журналов EFT',
                  'Launch the app to connect to EFT logs',
                )}
            </p>
            <button
              className="action secondary"
              disabled={!native}
              onClick={async () => {
                try {
                  await native.ChooseLogs()
                } catch (e) {
                  message(String(e))
                }
              }}
            >
              <FolderOpen size={16} />
              {t('Папка логов EFT', 'EFT logs folder')}
            </button>
            <p>
              {t(
                'Логи определяют начало рейда, карту и возврат в меню. Маршруты сохраняются на этом ПК.',
                'Logs identify the map and when a raid starts and ends. Routes are saved on this PC.',
              )}
            </p>
            <hr />
            <b>{statusText}</b>
            <p className="path">
              {status.Folder ||
                t(
                  'Для отслеживания папки запусти Azimut.exe',
                  'Launch Azimut.exe to monitor this folder',
                )}
            </p>
            <button
              className="action"
              disabled={!native}
              onClick={async () => {
                try {
                  await native.ChooseFolder()
                } catch (e) {
                  message(String(e))
                }
              }}
            >
              <FolderOpen size={16} />
              {t('Выбрать папку', 'Choose folder')}
            </button>
            <button
              className="action secondary"
              disabled={!native || !!raid}
              onClick={() => document.getElementById('upload').click()}
            >
              <Upload size={16} />
              {t('Открыть снимки', 'Open screenshots')}
            </button>
            <input id="upload" type="file" accept=".png" multiple hidden onChange={openShots} />
            <p>
              {t(
                'Используй команду снимка экрана EFT. Позиция и направление берутся из имени PNG. Новая точка появляется только при следующем снимке.',
                'Use the EFT screenshot action. Azimut reads your position and heading from the PNG filename. Each new screenshot adds a point.',
              )}
            </p>
            <p>
              {t(
                'Для ручного импорта сначала выбери карту и снимки одного рейда. Импорт заменит маршрут и расставит точки по времени изменения файлов. Название локации в имени PNG отсутствует.',
                'Choose a map and import screenshots from one raid. This replaces the displayed route and orders points by file modification time. PNG filenames do not include the map.',
              )}
            </p>
            <p>
              {t(
                'Данные остаются на компьютере. Разрешение BSG на такую обработку логов и снимков не подтверждено.',
                'Your raid data stays on this PC. BSG approval for processing logs and screenshots is unconfirmed.',
              )}
            </p>
            <div className="credit">
              {location.file
                ? t(
                    'Карта © Shebuka · tarkov.dev · CC BY-NC-SA 4.0 · изменены цвета и поворот',
                    'Map © Shebuka · tarkov.dev · CC BY-NC-SA 4.0 · colors and rotation modified',
                  )
                : t('Карта © tarkov.dev', 'Map © tarkov.dev')}
            </div>
          </aside>
        )}
        {location.file &&
          floor !== location.base &&
          !location.layers.some((l) => l.n === floor && l.group) && (
            <div className="warning">
              {t(
                floor + '-й этаж · детальный план отсутствует',
                'Floor ' + floor + ' · No detailed floor plan available',
              )}
            </div>
          )}
        {filters.alerts && banner && (
          <div
            role="status"
            key={String(banner.started)}
            className={'surface raidBanner ' + (banner.started ? 'start' : 'end')}
          >
            {banner.started ? <Navigation size={21} /> : <Check size={22} />}
            <span>
              {banner.started
                ? t('Рейд начался', 'Raid started')
                : t('Рейд завершён', 'Raid ended')}
            </span>
            <b>
              {locations[banner.map]?.title}
              {banner.started && roles[raid?.Side] ? ' · ' + roles[raid.Side] : ''}
            </b>
          </div>
        )}
        {nearQuest && raid && !archive && !home && (
          <div className="surface questAlert" role="status">
            <Flag size={19} />
            <div>
              <strong>{t('Рядом с целью', 'Nearby objective')}</strong>
              {nearQuest.slice(0, 3).map((p) => (
                <button
                  key={p.id + p.hint}
                  onClick={() => {
                    choose(p)
                    setNearQuest(null)
                  }}
                  title={p.hint}
                >
                  <span>
                    {p.title}
                    <small>{p.hint}</small>
                  </span>
                  <b>
                    {Math.round(p.distance)} {t('м', 'm')}
                  </b>
                </button>
              ))}
              {nearQuest.length > 3 && (
                <small>
                  {t('Ещё целей ·', 'More objectives ·')} {nearQuest.length - 3}
                </small>
              )}
            </div>
            <button
              title={t('Скрыть уведомление о цели', 'Dismiss objective alert')}
              onClick={() => setNearQuest(null)}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {notice && (
          <div className="toast surface">
            <Info size={16} />
            {notice}
          </div>
        )}
        <div className="creditOnMap">
          {location.file
            ? t(
                'Карта © Shebuka · tarkov.dev · CC BY-NC-SA 4.0',
                'Map © Shebuka · tarkov.dev · CC BY-NC-SA 4.0',
              )
            : t('Карта © tarkov.dev', 'Map © tarkov.dev')}
        </div>
      </section>
      {archive && position && (
        <nav className="archiveNav" aria-label={t('Просмотр маршрута', 'Route replay')}>
          <button
            onClick={() => {
              reset()
              setPanel('history')
            }}
            title={t('Вернуться к истории рейдов', 'Return to raid history')}
          >
            <ArrowLeft size={16} />
            {t('К рейдам', 'Back to raids')}
          </button>
          <Outcome
            run={history.find((r) => r.Start === archive.Start) || resolve(archive)}
            manual={resultsByRaid[archive.Start]}
            change={markResult}
          />
          <button
            title={t('Предыдущий снимок', 'Previous screenshot')}
            disabled={frame === 0}
            onClick={() => seek(frame - 1)}
          >
            <ChevronLeft size={20} />
          </button>
          <span className="stepCount">
            {frame + 1} / {route.length}
          </span>
          <button
            title={t('Следующий снимок', 'Next screenshot')}
            disabled={frame === route.length - 1}
            onClick={() => seek(frame + 1)}
          >
            <ChevronRight size={20} />
          </button>
          <input
            type="range"
            min="1"
            max={route.length}
            value={frame + 1}
            disabled={route.length === 1}
            aria-label={t('Снимок маршрута', 'Route screenshot')}
            onChange={(e) => seek(Number(e.target.value) - 1)}
          />
          <time>{new Date(position.at).toLocaleTimeString(locale)}</time>
        </nav>
      )}
      <footer>
        <button
          className="source"
          onClick={() => toggle('settings')}
          title={raid && native?.ConfigureOCR ? ocr.description : status.Folder || statusText}
        >
          <span className={'dot ' + (ready ? 'ready' : '')} />
          {archive
            ? t('Архив · ', 'History · ') + timeLabel(archive.Start)
            : position?.imported
              ? t('Из файла', 'From file')
              : !ready
                ? statusText
                : raid
                  ? t('В рейде', 'In raid')
                  : logs.State === 'ready'
                    ? t('Между рейдами', 'Between raids')
                    : t('Снимки EFT', 'EFT screenshots')}
          {raid && native?.ConfigureOCR && recognition.enabled && (
            <span className={'ocrBadge ' + (ocr.state === 'live' ? 'ocrLive' : '')}>
              OCR{ocr.state === 'live' ? '' : ' · Ⅱ'}
            </span>
          )}
          <ChevronDown size={14} />
        </button>
        {position ? (
          <div className={'fix ' + (stale ? 'old' : '')}>
            <Navigation size={16} />
            <span>
              X <b>{format(position.x)}</b>
            </span>
            <span>
              Y <b>{format(position.y)}</b>
            </span>
            <span>
              Z <b>{format(position.z)}</b>
            </span>
            <b>{Math.round(position.angle) % 360}°</b>
            <span>
              {floorName(autoFloor, location)}{' '}
              {mapId === 'icebreaker' ? t('пал.', 'deck') : t('эт.', 'fl.')}
            </span>
            <span className="age">
              {archive
                ? dayLabel(archive.Start)
                : position.imported
                  ? t('Снимков · ', 'Screenshots · ') + route.length
                  : age < 60
                    ? age + t(' с назад', ' s ago')
                    : Math.floor(age / 60) + t(' мин назад', ' min ago')}
            </span>
            <button
              title={
                archive ? t('Закрыть архив', 'Close replay') : t('Сбросить маршрут', 'Reset route')
              }
              onClick={reset}
            >
              <RotateCcw size={16} />
            </button>
          </div>
        ) : (
          <button
            className="instruction"
            title={binding?.PrintScreen ? printWarning(binding) : binding?.Keys?.join(' / ')}
            onClick={() => toggle('settings')}
          >
            <Camera size={16} />
            {!native ? (
              t('Для отслеживания рейда запусти Azimut.exe', 'Run Azimut.exe to track a raid')
            ) : ready ? (
              <>
                {logs.State !== 'ready' && !raid
                  ? t('Проверь папку логов · ', 'Check logs folder · ')
                  : ''}
                {t('Снимок в игре', 'In-game screenshot')}
                {binding?.Preferred ? (
                  <kbd>{binding.Preferred}</kbd>
                ) : (
                  binding &&
                  (binding.Known
                    ? t('Не назначен', 'Unbound')
                    : t('Проверь клавишу', 'Check binding'))
                )}
                {binding?.PrintScreen && (
                  <AlertTriangle
                    className="bindAlert"
                    size={15}
                    aria-label={printWarning(binding)}
                  />
                )}
              </>
            ) : (
              <>
                {t('Выбери папку снимков EFT', 'Choose EFT screenshot folder')}{' '}
                <FolderOpen size={16} />
              </>
            )}
          </button>
        )}
        {autoInsert && binding?.Insert && raid && (
          <button
            className="stopInsert"
            title={t('Отключить автонажатие Insert', 'Turn off automatic Insert')}
            disabled={changingInsert}
            onClick={() => changeInsert(false)}
          >
            <Camera size={15} />
            Insert ·{' '}
            {deadline
              ? Math.max(0, Math.ceil((deadline - now) / 1000)) + t(' с', ' s')
              : t('пауза', 'paused')}{' '}
            <X size={14} />
          </button>
        )}
        <div className="coords">
          <MousePointer2 size={14} /> X {format(cursor?.lng)}　 Z {format(cursor?.lat)}
        </div>
      </footer>
      {!report && !raid && !panel && <UpdatePrompt update={update} />}
      {report && !raid && (
        <RaidReport
          home={home}
          run={
            history.find((r) => r.Start === report.Start) ||
            logRaids.find((r) => r.Start === report.Start) ||
            resolve(report)
          }
          manual={resultsByRaid[report.Start]}
          change={markResult}
          close={() => setReport(null)}
          review={(run) => openRoute(run.Map, run, true)}
        />
      )}
    </main>
  )
}
createRoot(document.getElementById('root')).render(<App />)
