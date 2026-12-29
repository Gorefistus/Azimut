import React, { useEffect, useRef, useState, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import {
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
import { raidStats } from './report.mjs'
import { dashboard, recommendations } from './hq.mjs'
import { Headquarters, HeatPanel } from './hq.jsx'
import './report.css'
import { mergeChanges, modes, questsFor, withCallouts, nearest, startSeason } from './journal.mjs'
import { DisplayOptions, Profile, QuestPanel, Nearby } from './journal.jsx'
import { proximity } from './supplies.mjs'
import otherPoints from './other-points.json'
import customs from './points.json'
import { level, normal, fits, locations, floorName } from './geo.mjs'
import './style.css'
import './journal.css'

const native = window.go?.main?.App
const runtime = window.runtime
const roles = { pmc: 'ЧВК', scav: 'Дикий' }
const outcomes = {
  Survived: 'Выжил',
  Killed: 'Погиб',
  Runner: 'Пробежка',
  MissingInAction: 'Пропал без вести',
  Left: 'Покинул рейд',
  Transit: 'Переход',
  Disconnected: 'Обрыв связи',
}
function Outcome({ run, manual, change }) {
  const logged = outcomes[run.Outcome]
  const value = manual || run.Outcome || ''
  return (
    <label className={'outcome ' + value}>
      <select
        aria-label={'Исход рейда · ' + timeLabel(run.Start)}
        value={manual || ''}
        onChange={(e) => change(run.Start, e.target.value)}
      >
        <option value="">{logged ? logged + ' · из лога' : 'Не указан'}</option>
        {Object.entries(outcomes).map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </select>
      <small>{manual ? 'Вручную' : logged ? 'Подтверждено игрой' : 'Нет записи в логе'}</small>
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
    return near ? near.title + ' · ' + Math.round(near.distance) + ' м' : 'Нет ориентира'
  }
  const canReview = !!location && pts.length > 0
  return (
    <dialog className="report" ref={ref} aria-label="Итоги рейда" onCancel={close}>
      <div className="reportTop">
        <div>
          <div className="reportLabel">
            <ChartNoAxesColumn size={17} />
            Итоги рейда
          </div>
          <h2>{location?.title || 'Неизвестная локация'}</h2>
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
        <button title="Закрыть итоги" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <div className="reportBody">
        <div className="reportMap">
          {location && <RoutePreview location={location} points={pts} />}
          {!canReview && <span>{location ? 'Снимков за этот рейд нет' : 'Карта недоступна'}</span>}
          {location && (
            <small>{location.file ? '© Shebuka · ' : '© '}tarkov.dev · CC BY-NC-SA 4.0</small>
          )}
        </div>
        <div className="reportData">
          <div>
            <Timer />
            Время в рейде<strong>{stats.duration}</strong>
          </div>
          <div title="Сумма расстояний по прямой между соседними точками на карте">
            <Route />
            Путь по снимкам<strong>{stats.distance}</strong>
          </div>
          <div>
            <Camera />
            Снимки<strong>{stats.count}</strong>
          </div>
          {canReview ? (
            <div className="reportPlaces">
              {pts.length > 1 && (
                <div>
                  <small>Первый снимок</small>
                  {place(pts[0])}
                </div>
              )}
              <div>
                <small>{pts.length > 1 ? 'Последний снимок' : 'Ближайший ориентир'}</small>
                {place(pts.at(-1))}
              </div>
            </div>
          ) : (
            <p>Для записи маршрута сделай снимок в игре клавишей Insert.</p>
          )}
        </div>
      </div>
      <div className="reportActions">
        <button onClick={close}>{home ? 'В штаб' : 'К карте'}</button>
        {canReview && (
          <button className="reportReview" onClick={() => review(run)}>
            <Route size={17} />
            Разобрать маршрут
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
  new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
const dayLabel = (at) =>
  new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
const logLabels = {
  ready: 'Логи подключены',
  missing: 'Папка логов не найдена',
  error: 'Ошибка чтения логов',
  waiting: 'Ожидание запуска EFT',
  starting: 'Поиск логов',
  browser: 'Доступно в Azimut.exe',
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
  const [modeChoice, setModeChoice] = useStored('mode-choice', 'auto')
  const [detected, detect] = useState('')
  const [banner, setBanner] = useState(null)
  const bannerTimer = useRef()
  const [preferredSide, setPreferredSide] = useStored('side', 'pmc')
  const [manualSide, overrideSide] = useState(null)
  const [floorMode, setFloor] = useState('auto')
  const [logs, setLogs] = useState({ State: native ? 'starting' : 'browser', Folder: '' })
  const [history, setHistory] = useState([])
  const [logRaids, setLogRaids] = useState([])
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
  const [saving, setSaving] = useState(false)
  const [autoInsert, setAutoInsert] = useState(null)
  const [deadline, setDeadline] = useState(0)
  const [changingInsert, setChangingInsert] = useState(false)
  const [raid, setRaid] = useState(null)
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
  const mode = raid?.Mode || (modeChoice === 'auto' ? detected : modeChoice) || 'Regular'
  const packingId = mode === 'PvpSeason' ? mode + '-' + (book.seasonStart || 0) : mode
  const marks = packing[packingId] || {}
  const savePacking = (changes) =>
    setPacking((prev) => ({ ...prev, [packingId]: { ...prev[packingId], ...changes } }))
  const quests = useMemo(() => questsFor(book[mode], mapId), [book, mode, mapId])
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
        updated[id] = { status, manual: true, at: Date.now(), log: record?.manual ? record.log : record }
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
  const ranks = useMemo(() => recommendations(quests), [quests])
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
  }, [raid?.Start, raid?.Side, mode, mapId, filters.questAlerts, filters.questRadius])
  useEffect(() => {
    if (!position?.live || processed.current === position) return
    processed.current = position
    if (!filters.questAlerts || !raid || raid.Map !== mapId || raid.Side === 'scav' || archive) return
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
  const message = (t) => {
    notify(t)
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
      message('Не удалось изменить настройку автонажатия Insert')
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
    if (!fits(fix, locations[mapRef.current]))
      return message('Координаты вне выбранной карты. Проверь локацию.')
    setHome(false)
    setArchive(null)
    setRoute((r) => [...(r.at(-1)?.imported ? [] : r.slice(-499)), fix])
    setNow(Date.now())
  }
  const openShots = async (e) => {
    const files = Array.from(e.target.files || []).sort((a, b) => a.lastModified - b.lastModified)
    e.target.value = ''
    if (!files.length || !native) return
    if (files.length > 500) return message('Выбери до 500 снимков одного рейда.')
    try {
      const fixes = await Promise.all(
        files.map(async (f) => ({
          ...toFix(await native.Parse(f.name), f.lastModified),
          imported: true,
        })),
      )
      if (!fixes.every((p) => fits(p, location)))
        return message('Часть координат вне выбранной карты. Выбери снимки одного рейда.')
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
        runtime.EventsOn('autoInsert', setAutoInsert),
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
            message('Локация не распознана. Отметки приостановлены.')
            return
          }
          openRoute(run.Map, run)
          announce(true, run.Map)
        }),
        runtime.EventsOn('raidEnd', (run) => {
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
    if (selected?.type === 'quest' && !points.some((p) => p.id === selected.id)) select(null)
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
    starting: 'Подключение',
    ready: 'Папка подключена',
    missing: 'Папка не найдена',
    error: 'Папка недоступна',
    browser: 'Просмотр в браузере',
  }[status.State]
  return (
    <main className={home ? 'inHQ' : archive ? 'reviewing' : ''}>
      <header>
        <div className="brand">
          <Logo />
          АЗИМУТ
        </div>
        {!raid && (
          <button
            className={'hqNav ' + (home ? 'active' : '')}
            title="Штаб"
            aria-pressed={home}
            onClick={() => {
              reset()
              setHeat(false)
              setHome(true)
            }}
          >
            <LayoutDashboard size={17} />
            <span>Штаб</span>
          </button>
        )}
        {home ? (
          <button
            className="hqNav"
            title="Открыть карту"
            onClick={() => {
              close()
              setHome(false)
            }}
          >
            <MapPinned size={18} />
            Карта
          </button>
        ) : (
          <button
            className="mapName"
            disabled={!!raid}
            title={raid ? 'Карта текущего рейда' : 'Выбрать локацию'}
            onClick={() => toggle('maps')}
          >
            <MapPinned size={18} />
            <span>{raid?.Map === 'unknown' ? 'Неизвестная карта' : location.title}</span>
            {raid ? <i className="dot ready" /> : <ChevronDown size={14} />}
          </button>
        )}
        <div className="search">
          <Search size={17} />
          <input
            ref={input}
            value={query}
            placeholder="Найти на карте"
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
            <button title="Очистить поиск" onClick={() => setQuery('')}>
              <X size={15} />
            </button>
          ) : (
            <kbd>Ctrl F</kbd>
          )}
          {panel === 'search' && (
            <div className="results surface">
              {results.length === 0 && <p>Ничего не найдено</p>}
              {results.map((p, i) => {
                const [label, Icon, color] = types[p.type]
                return (
                  <button key={i} onClick={() => choose(p)}>
                    <Icon size={16} color={color} />
                    <span>{p.title}</span>
                    <small>{p.side === 'scav' ? 'Дикий' : p.side === 'pmc' ? 'ЧВК' : label}</small>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="headerTools">
          <button
            title="Задания"
            className={'historyBtn ' + (panel === 'quests' || panel === 'plan' ? 'gold' : '')}
            onClick={() => {
              select(null)
              if (panel === 'plan') close()
              else toggle('quests')
            }}
          >
            <Flag size={17} />
            <span>Задания</span>
          </button>
          <button
            title="История рейдов"
            className={'historyBtn ' + (panel === 'history' || archive ? 'gold' : '')}
            onClick={() => toggle('history')}
          >
            <History size={17} />
            <span>История</span>
          </button>
          <button
            title="Настройки и снимки"
            className={panel === 'settings' ? 'gold' : ''}
            onClick={() => toggle('settings')}
          >
            <Settings2 />
          </button>
          <button title="Полный экран (F11)" onClick={fullscreen}>
            {full ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </header>
      <section className="canvas">
        {home && (
          <Headquarters
            marks={marks}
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
          heatPoints={heat ? heatPoints : null}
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
            Слои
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
                      ? 'Роль в этом рейде по логам'
                      : 'Показать выходы для ' + (s === 'pmc' ? 'ЧВК' : 'Дикого')
                  }
                  className={side === s ? 'chosen' : ''}
                >
                  {roles[s]}
                  {s === detectedSide && <i className="dot ready" aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
          <Profile value={modeChoice} detected={detected} locked={raid?.Mode} onChange={switchMode} />
        </div>
        {floors.length > 1 && (
          <div className="rightCorner surface switch" aria-label="Этаж">
            <small>{mapId === 'icebreaker' ? 'ПАЛУБА' : 'ЭТАЖ'}</small>
            {['auto', ...floors].map((n) => (
              <button
                key={n}
                className={
                  n === floorMode ? 'chosen' : floorMode === 'auto' && n === floor ? 'gold' : ''
                }
                onClick={() => setFloor(n)}
              >
                {n === 'auto' ? 'Авто' : floorName(n, location)}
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
            key={mode + panel}
            {...{ marks, raid, home }}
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
              Локации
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
              История рейдов · {modes[mode]}
              <button onClick={close}>
                <X size={17} />
              </button>
            </div>
            {raid && <p>Открыть архив можно после окончания текущего рейда.</p>}
            {past.length === 0 && <p>Здесь появятся маршруты завершённых рейдов с игровыми снимками.</p>}
            {past.map((run) => (
              <div key={run.Start} className="historyRow">
                <button
                  className={'past ' + (archive?.Start === run.Start ? 'current' : '')}
                  disabled={!!raid || !locations[run.Map]}
                  onClick={() => openRoute(run.Map, run, true)}
                >
                  <Route size={19} />
                  <span>
                    <strong>
                      {locations[run.Map]?.title || 'Неизвестная карта'}
                      {roles[run.Side] ? ' · ' + roles[run.Side] : ''}
                    </strong>
                    <small>
                      {dayLabel(run.Start)} · {timeLabel(run.Start)}
                      {run.End ? ' – ' + timeLabel(run.End) : ''}
                      {' · ' + (modes[run.Mode] || 'без режима')}
                    </small>
                  </span>
                  <b title="Число снимков">{run.Points.length}</b>
                </button>
                <Outcome run={run} manual={resultsByRaid[run.Start]} change={markResult} />
                <button
                  title="Итоги рейда"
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
              Число рядом с рейдом показывает количество снимков. Если в логе нет исхода, выбери его
              справа. Первый пункт списка сбрасывает ручную отметку.
            </p>
          </aside>
        )}
        {panel === 'layers' && (
          <aside className="surface layerBox">
            <div className="panelTitle">
              Слои карты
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
              Тепловая карта
              <i className={heat ? 'checked' : ''}>{heat && <Check size={14} strokeWidth={3} />}</i>
            </button>
            {Object.entries({ ...types, path: ['Маршрут', Route, '#ffb854'] })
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
                ? 'Ключи и контейнеры показаны для выбранного этажа. Доступность выходов проверяй в игре.'
                : 'Справочные слои зависят от локации. Доступность выходов проверяй в игре.'}
            </p>
          </aside>
        )}
        {panel === 'settings' && (
          <aside className="surface settings">
            <div className="panelTitle">
              Настройки
              <button onClick={close}>
                <X size={17} />
              </button>
            </div>
            <button
              type="button"
              className="row"
              role="switch"
              aria-checked={!!autoInsert}
              disabled={autoInsert === null || changingInsert}
              onClick={() => changeInsert(!autoInsert)}
            >
              Автообновление по Insert
              <i className={autoInsert ? 'checked' : ''}>
                {autoInsert && <Check size={14} strokeWidth={3} />}
              </i>
            </button>
            <p>
              Только в рейде с активным окном EFT. Первое нажатие через 5–13 с, затем каждые 15–35 с.
              Назначь Insert на снимок экрана в игре.
            </p>
            <p className="insertWarning">
              Steam запрещает игровые макросы (п. 4.C). Автонажатия могут привести к ограничению
              аккаунта. Для Steam используй ручной Insert.
            </p>
            <hr />
            <button
              type="button"
              className="row cleanup"
              role="switch"
              aria-checked={!!cleanup}
              disabled={cleanup === null || saving}
              onClick={async () => {
                setSaving(true)
                try {
                  await native.SetCleanup(!cleanup)
                  setCleanup(!cleanup)
                } catch {
                  message('Не удалось сохранить настройку снимков')
                } finally {
                  setSaving(false)
                }
              }}
            >
              Снимки в корзину после записи
              <i className={cleanup ? 'checked' : ''}>
                {cleanup && <Check size={14} strokeWidth={3} />}
              </i>
            </button>
            <p>
              Только новые PNG из текущего рейда, когда точка уже сохранена в истории. Старые снимки и
              ручной импорт останутся на диске.
            </p>
            <hr />
            <b>На карте</b>
            <DisplayOptions filters={filters} onToggle={toggleLayer} />
            {filters.questAlerts && (
              <label className="kitMap">
                Радиус уведомления
                <select
                  value={filters.questRadius}
                  onChange={(e) => setFilters((v) => ({ ...v, questRadius: Number(e.target.value) }))}
                >
                  {[25, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} м
                    </option>
                  ))}
                </select>
              </label>
            )}
            <hr />
            <b>{logLabels[logs.State]}</b>
            <p className="path">{logs.Folder || 'Запусти приложение для подключения журналов EFT'}</p>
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
              Папка логов EFT
            </button>
            <p>Логи определяют начало рейда, карту и возврат в меню. Маршруты сохраняются на этом ПК.</p>
            <hr />
            <b>{statusText}</b>
            <p className="path">{status.Folder || 'Для отслеживания папки запусти Azimut.exe'}</p>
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
              Выбрать папку
            </button>
            <button
              className="action secondary"
              disabled={!native || !!raid}
              onClick={() => document.getElementById('upload').click()}
            >
              <Upload size={16} />
              Открыть снимки
            </button>
            <input id="upload" type="file" accept=".png" multiple hidden onChange={openShots} />
            <p>
              Сделай снимок в игре клавишей Insert. Позиция и направление берутся из имени PNG. Новая
              точка появляется только при следующем снимке.
            </p>
            <p>
              Для ручного импорта сначала выбери карту и снимки одного рейда. Импорт заменит маршрут и
              расставит точки по времени изменения файлов. Название локации в имени PNG отсутствует.
            </p>
            <p>
              Данные остаются на компьютере. Разрешение BSG на такую обработку логов и снимков не
              подтверждено.
            </p>
            <div className="credit">
              {location.file
                ? 'Карта © Shebuka · tarkov.dev · CC BY-NC-SA 4.0 · изменены цвета и поворот'
                : 'Карта © tarkov.dev'}
            </div>
          </aside>
        )}
        {location.file &&
          floor !== location.base &&
          !location.layers.some((l) => l.n === floor && l.group) && (
            <div className="warning">{floor}-й этаж · детальный план отсутствует</div>
          )}
        {filters.alerts && banner && (
          <div
            role="status"
            key={String(banner.started)}
            className={'surface raidBanner ' + (banner.started ? 'start' : 'end')}
          >
            {banner.started ? <Navigation size={21} /> : <Check size={22} />}
            <span>{banner.started ? 'Рейд начался' : 'Рейд завершён'}</span>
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
              <strong>Рядом с целью</strong>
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
                  <b>{Math.round(p.distance)} м</b>
                </button>
              ))}
              {nearQuest.length > 3 && <small>Ещё целей · {nearQuest.length - 3}</small>}
            </div>
            <button title="Скрыть уведомление о цели" onClick={() => setNearQuest(null)}>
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
          {location.file ? 'Карта © Shebuka · tarkov.dev · CC BY-NC-SA 4.0' : 'Карта © tarkov.dev'}
        </div>
      </section>
      {archive && position && (
        <nav className="archiveNav" aria-label="Просмотр маршрута">
          <button
            onClick={() => {
              reset()
              setPanel('history')
            }}
            title="Вернуться к истории рейдов"
          >
            <ArrowLeft size={16} />К рейдам
          </button>
          <Outcome
            run={history.find((r) => r.Start === archive.Start) || archive}
            manual={resultsByRaid[archive.Start]}
            change={markResult}
          />
          <button title="Предыдущий снимок" disabled={frame === 0} onClick={() => seek(frame - 1)}>
            <ChevronLeft size={20} />
          </button>
          <span className="stepCount">
            {frame + 1} / {route.length}
          </span>
          <button
            title="Следующий снимок"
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
            aria-label="Снимок маршрута"
            onChange={(e) => seek(Number(e.target.value) - 1)}
          />
          <time>{new Date(position.at).toLocaleTimeString('ru-RU')}</time>
        </nav>
      )}
      <footer>
        <button
          className="source"
          onClick={() => toggle('settings')}
          title={status.Folder || statusText}
        >
          <span className={'dot ' + (ready ? 'ready' : '')} />
          {archive
            ? 'Архив · ' + timeLabel(archive.Start)
            : position?.imported
              ? 'Из файла'
              : !ready
                ? statusText
                : raid
                  ? 'В рейде'
                  : logs.State === 'ready'
                    ? 'Между рейдами'
                    : 'Снимки EFT'}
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
              {floorName(autoFloor, location)} {mapId === 'icebreaker' ? 'пал.' : 'эт.'}
            </span>
            <span className="age">
              {archive
                ? dayLabel(archive.Start)
                : position.imported
                  ? 'Снимков · ' + route.length
                  : age < 60
                    ? age + ' с назад'
                    : Math.floor(age / 60) + ' мин назад'}
            </span>
            <button title={archive ? 'Закрыть архив' : 'Сбросить маршрут'} onClick={reset}>
              <RotateCcw size={16} />
            </button>
          </div>
        ) : (
          <button className="instruction" onClick={() => toggle('settings')}>
            <Camera size={16} />
            {!native ? (
              'Для отслеживания рейда запусти Azimut.exe'
            ) : ready ? (
              <>
                {logs.State !== 'ready' && !raid ? 'Проверь папку логов · ' : ''}Снимок в игре{' '}
                <kbd>Insert</kbd>
              </>
            ) : (
              <>
                Выбери папку снимков EFT <FolderOpen size={16} />
              </>
            )}
          </button>
        )}
        {autoInsert && raid && (
          <button
            className="stopInsert"
            title="Отключить автонажатие Insert"
            disabled={changingInsert}
            onClick={() => changeInsert(false)}
          >
            <Camera size={15} />
            Insert · {deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) + ' с' : 'пауза'}{' '}
            <X size={14} />
          </button>
        )}
        <div className="coords">
          <MousePointer2 size={14} /> X {format(cursor?.lng)}　 Z {format(cursor?.lat)}
        </div>
      </footer>
      {report && !raid && (
        <RaidReport
          home={home}
          run={
            history.find((r) => r.Start === report.Start) ||
            logRaids.find((r) => r.Start === report.Start) ||
            report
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
