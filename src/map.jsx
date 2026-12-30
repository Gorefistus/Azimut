import { t, locale } from './i18n.mjs'
import { secondaryLabels } from './map-locale.mjs'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ObjectiveProgress } from './journal.jsx'
import { renderToStaticMarkup } from 'react-dom/server'
import L from 'leaflet'
import {
  Plus,
  Minus,
  Scan,
  LocateFixed,
  LogOut,
  KeyRound,
  Box,
  Flag,
  MapPin,
  ScanLine,
  ChevronDown,
} from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { level, floorName, latlng, cluster } from './geo.mjs'
import { density } from './hq.mjs'
import { matchRaidExits } from './map-exits.mjs'
import './map-exits.css'
const drawings = import.meta.glob('./*.svg', { query: '?raw', import: 'default', eager: true })
export const types = {
  exit: [t('Выходы', 'Extracts'), LogOut, '#6be3ba'],
  quest: [t('Задания', 'Quests'), Flag, '#fdc76c'],
  key: [t('Ключи', 'Keys'), KeyRound, '#c7acff'],
  loot: [t('Контейнеры', 'Containers'), Box, '#8dc9ff'],
  label: [t('Ориентиры', 'Landmarks'), MapPin, '#e1e6dc'],
}
const sides = { pmc: t('ЧВК', 'PMC'), scav: t('Дикий', 'Scav'), shared: t('Совместный', 'Co-op') }
const icon = (html, size = 28) => L.divIcon({ html, className: 'pin', iconSize: [size, size] })
const NS = 'http://www.w3.org/2000/svg'
// For decks supplied as tiles, invert the source pixel transform. Leaflet
// uses world X to the right and Z upwards on every location.
function tileSheet(location) {
  const svg = document.createElementNS(NS, 'svg')
  const [a, b, c, d] = location.transform
  const lab = location.id === 'the-lab',
    ice = location.id === 'icebreaker'
  const count = lab ? 4 : 2,
    size = lab ? 175 : 256
  const span = size * count
  const bounds = ice
    ? [
        [-d / c, (b - size / count) / a],
        [(size - d) / c, b / a],
      ]
    : [
        [-b / a, -d / c],
        [(size - b) / a, (size - d) / c],
      ]
  svg.setAttribute('viewBox', ice ? '0 0 256 512' : '0 0 ' + span + ' ' + span)
  const floorSheet = (floor) => {
    const base = lab
      ? ['labtechnical', 'lab', 'lab2nd'][floor]
      : ice
        ? floor === 0
          ? 'ice'
          : 'deck' + floor
        : 'maze'
    if (svg.dataset.base === base) return
    svg.dataset.base = base
    const sheet = document.createElementNS(NS, 'g')
    sheet.setAttribute(
      'transform',
      ice ? 'translate(256 512) rotate(180)' : 'translate(0 ' + span + ') rotate(-90)',
    )
    for (let x = 0; x < (ice ? 1 : count); x++)
      for (let y = 0; y < count; y++) {
        const tile = document.createElementNS(NS, 'image')
        const props = {
          x: x * size,
          y: y * size,
          width: size,
          height: size,
          href: '/tiles/' + base + '-' + x + '-' + y + '.png',
        }
        for (const [k, v] of Object.entries(props)) tile.setAttribute(k, v)
        sheet.append(tile)
      }
    svg.replaceChildren(sheet)
  }
  return { svg, bounds, show: floorSheet }
}
function baseMap(map, location) {
  const opts = { interactive: false, pane: 'tilePane' }
  if (!location.file) {
    const { svg, bounds, show } = tileSheet(location)
    svg.classList.add('terrain', 'tiles')
    svg.setAttribute('preserveAspectRatio', 'none')
    L.svgOverlay(svg, bounds, opts).addTo(map)
    return show
  }
  const raw = drawings['./' + location.file]
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml').documentElement
  const ground = document.importNode(doc, true)
  ground.setAttribute('preserveAspectRatio', 'none')
  ground.querySelector('#style_common')?.remove()
  const sheet = document.createElementNS(NS, 'g')
  const { width: w, height: h } = ground.viewBox.baseVal
  if (location.rotation === 90) {
    sheet.setAttribute('transform', 'translate(' + h + ' 0) rotate(90)')
    ground.setAttribute('viewBox', '0 0 ' + h + ' ' + w)
  } else sheet.setAttribute('transform', 'translate(' + w + ' ' + h + ') rotate(180)')
  for (const node of [...ground.children]) if (node.tagName === 'g') sheet.append(node)
  ground.append(sheet)
  ground.classList.add('terrain')
  L.svgOverlay(ground, location.bounds, opts).addTo(map)
  return (floor) => {
    const active = location.layers.find((l) => l.n === floor)?.group
    for (const node of sheet.children) {
      const permanent = node.id === location.main || node.hasAttribute('data-keep-with-group')
      node.style.display = permanent || node.id === active ? '' : 'none'
      node.style.opacity = active && node.hasAttribute('data-keep-with-group') ? '.32' : '1'
    }
    ground.classList.toggle('basement', floor === 0)
  }
}
function addHeat(map, location, points) {
  const data = density(points, location)
  if (!data) return
  const canvas = document.createElement('canvas')
  canvas.width = data.width
  canvas.height = data.height
  canvas.getContext('2d').putImageData(new ImageData(data.pixels, data.width, data.height), 0, 0)
  return L.imageOverlay(canvas.toDataURL(), data.bounds, {
    pane: 'tilePane',
    // Leaflet positions SVG terrain at 200 within the tile pane.
    zIndex: 300,
    className: 'heatOverlay',
    interactive: false,
  }).addTo(map)
}
// A read-only overview that uses the same world transform as the live map.
export function RoutePreview({ location, points, heat = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const map = L.map(ref.current, {
      crs: L.CRS.Simple,
      attributionControl: false,
      zoomControl: false,
      zoomSnap: 0,
      minZoom: -5,
      maxZoom: 2,
      dragging: false,
      scrollWheelZoom: false,
      touchZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      preferCanvas: true,
    })
    const path = points.map((p) => [p.Z, p.X])
    const fit = () => {
      map.invalidateSize({ pan: false })
      map.fitBounds(path.length ? path : location.bounds, {
        padding: [44, 44],
        maxZoom: heat
          ? Math.log2(Math.min(2, 450 / (location.bounds[1][1] - location.bounds[0][1])))
          : path.length === 1
            ? 0
            : 1.65,
        animate: false,
      })
    }
    fit()
    baseMap(map, location)(location.base)
    if (heat) addHeat(map, location, points)
    if (!heat && path.length > 1) {
      L.polyline(path, { weight: 7, color: '#121715', interactive: false }).addTo(map)
      L.polyline(path, { weight: 3.5, color: '#ffc267', interactive: false }).addTo(map)
    }
    const dot = (coord, fillColor, radius) =>
      L.circleMarker(coord, {
        radius,
        weight: 2.5,
        color: '#10181a',
        fillColor,
        fillOpacity: 1,
        interactive: false,
      }).addTo(map)
    if (!heat && path.length > 1) dot(path[0], '#75e7c4', 8)
    if (!heat && path.length) dot(path.at(-1), '#ffc267', 6)
    const observer = new ResizeObserver(fit)
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      map.remove()
    }
  }, [location, points, heat])
  return <div className="map" ref={ref} aria-hidden="true" />
}
function floorLabel(p, location) {
  const number = floorName(level(p, location), location)
  return location.id === 'icebreaker'
    ? t(`${number} пал.`, `Deck ${number}`)
    : t(`${number} эт.`, `Floor ${number}`)
}
const extractStates = {
  listed: t('В списке рейда', 'Listed in raid'),
  possible: t('Возможное совпадение', 'Possible match'),
  unlisted: t('Не замечен в списке', 'Not seen in list'),
  unknown: t('Нет точной привязки', 'No unique location'),
}

function RaidExits({ data, choose }) {
  const ref = useRef(null)
  useEffect(() => {
    const panel = ref.current
    const dismiss = (e) => {
      if (panel.open && (e.key === 'Escape' || !panel.contains(e.target))) panel.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', dismiss)
    }
  }, [])
  const unmatched = data.rows.length - data.listed
  return (
    <details ref={ref} className="extractsLive surface">
      <summary title={t('Список выходов на экране игры', 'Extract list seen in game')}>
        <ScanLine size={16} />
        {t('Выходы рейда', 'Raid extracts')}
        <b>{data.listed}</b>
        {unmatched > 0 && <span>+{unmatched} ?</span>}
        <ChevronDown size={14} />
      </summary>
      <div className="extractList surface">
        <p>
          {t(
            'Подсвечены выходы из списка. Проверь условия в игре.',
            'Highlighted extracts appeared on screen. Check requirements in game.',
          )}
        </p>
        {data.rows.map(({ text, state, point }, index) => (
          <button
            key={index}
            data-raid-exit={state}
            disabled={!point}
            title={extractStates[state]}
            onClick={() => {
              ref.current.open = false
              choose(point)
            }}
          >
            <span>{text || t('Не удалось прочитать', 'Unreadable')}</span>
            {point && <LocateFixed size={14} />}
          </button>
        ))}
        {unmatched > 0 && (
          <p>{t('? — проверь название или точку на карте.', '? — Verify the name or location.')}</p>
        )}
        {!!data.transits.length && (
          <>
            <strong>{t('Переходы', 'Transits')}</strong>
            {data.transits.map((text) => (
              <div key={text}>{text}</div>
            ))}
          </>
        )}
      </div>
    </details>
  )
}

function popup(entries, location, extracts) {
  const el = document.createElement('div')
  el.className = 'descriptions'
  for (const p of entries) {
    const line = document.createElement('div')
    const meta = document.createElement('small')
    meta.style.color = types[p.type][2]
    meta.textContent =
      p.type === 'exit'
        ? t('Выход · ', 'Extract · ') + sides[p.side]
        : types[p.type][0] + (p.type === 'label' ? '' : ' · ' + floorLabel(p, location))
    const status = extracts?.state(p)
    if (status) {
      meta.textContent += ' · ' + extractStates[status]
      if (status !== 'listed')
        meta.style.color = status === 'possible' ? 'var(--amber)' : 'var(--soft)'
    }
    const title = document.createElement('b')
    title.textContent = p.title
    const hint = document.createElement('span')
    hint.textContent = p.hint || ''
    line.append(meta, title, hint)
    el.append(line)
  }
  return el
}
// Keep labels attached to their exit. Slide them sideways first, then use
// the next line when nearby exits leave no space directly below the pin.
function layoutExitLabels(map) {
  const root = map.getContainer()
  if (!root.isConnected) return
  const view = root.getBoundingClientRect()
  const pins = [...root.querySelectorAll('.point.exit')].map((el) => {
    const label = el.querySelector('.exit-label')
    return { label, pin: el.getBoundingClientRect(), box: label.getBoundingClientRect() }
  })
  const occupied = pins.map(({ pin }) => pin)
  const nearbyPanel = root.parentElement.querySelector('.nearby')
  if (nearbyPanel) occupied.push(nearbyPanel.getBoundingClientRect())
  const summary = root.parentElement.querySelector('.extractsLive summary')
  if (summary) occupied.push(summary.getBoundingClientRect())
  for (const goal of root.querySelectorAll('.point.quest'))
    occupied.push(goal.getBoundingClientRect())
  occupied.push(root.parentElement.querySelector('.mapBtns').getBoundingClientRect())
  const intersects = (a, b) =>
    a.left < b.right + 3 && a.right > b.left - 3 && a.top < b.bottom + 3 && a.bottom > b.top - 3
  for (const { label, pin, box } of pins.sort((a, b) => a.pin.top - b.pin.top)) {
    const center = pin.left + pin.width / 2
    const top = pin.bottom + 3
    if (center < view.left || center > view.right || top < view.top || pin.top > view.bottom)
      continue
    const offsets = [0]
    for (let dx = 4; dx <= box.width / 2 + 44; dx += 4) offsets.push(-dx, dx)
    let y = top
    let placed
    while (!placed) {
      let next = Infinity
      for (const dx of offsets) {
        const left = Math.max(
          view.left + 4,
          Math.min(center + dx - box.width / 2, view.right - box.width - 4),
        )
        const rect = { left, right: left + box.width, top: y, bottom: y + box.height }
        const hit = occupied.find((other) => intersects(rect, other))
        if (!hit) {
          placed = rect
          break
        }
        next = Math.min(next, hit.bottom + 3)
      }
      y = next
    }
    occupied.push(placed)
    label.style.transform = `translate(${placed.left - center}px, ${placed.top - top}px)`
    // A short leader identifies the correct pin on compact displays.
    const dx = Math.max(placed.left + 4, Math.min(center, placed.right - 4)) - center
    const dy = placed.top - pin.bottom
    const leader = label.previousElementSibling
    leader.style.width = Math.hypot(dx, dy) + 'px'
    leader.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`
  }
  const landmarks = [...root.querySelectorAll('.landmark')]
  landmarks.sort(
    (a, b) => Number(b.classList.contains('closeBy')) - Number(a.classList.contains('closeBy')),
  )
  for (const label of landmarks) {
    const rect = label.getBoundingClientRect()
    const hidden = occupied.some((box) => intersects(rect, box))
    label.style.visibility = hidden ? 'hidden' : ''
    if (!hidden) occupied.push(rect)
  }
}
function drawPoints(
  map,
  layer,
  filters,
  floor,
  side,
  points,
  location,
  nearby,
  extracts,
  openGoals,
) {
  layer.clearLayers()
  const scale = map.getZoomScale(map.getZoom(), 0)
  const visible = points.filter(
    (p) =>
      filters[p.type] &&
      (p.type !== 'exit' || p.side === side || p.side === 'shared') &&
      (!['key', 'loot'].includes(p.type) || level(p, location) === floor),
  )
  for (const p of visible.filter((p) => p.type === 'label')) {
    const close = nearby.some((q) => q.x === p.x && q.z === p.z)
    if (!close && scale < 1.6 && secondaryLabels.has(p.title)) continue
    const label = document.createElement('span')
    label.textContent = p.title
    label.className = 'landmark' + (close ? ' closeBy' : '')
    L.marker(latlng(p), {
      icon: icon(label, 0),
      interactive: false,
      keyboard: false,
      zIndexOffset: -1500,
    }).addTo(layer)
  }
  const groups = cluster(
    visible.filter((p) => p.type !== 'label' && p.type !== 'quest'),
    scale,
    scale >= 12 ? 20 : 34,
  )
  groups.push(
    ...cluster(
      visible.filter((p) => p.type === 'quest'),
      scale,
      26,
    ),
  )
  for (const entries of groups) {
    entries.sort((a, b) => Object.keys(types).indexOf(a.type) - Object.keys(types).indexOf(b.type))
    const p = entries[0],
      [, Icon, color] = types[p.type]
    const isExit = p.type === 'exit'
    const states = isExit && extracts ? entries.map(extracts.state) : []
    const status = ['listed', 'possible', 'unlisted'].find((s) => states.includes(s))
    const html = renderToStaticMarkup(
      <div className={'point ' + p.type} data-raid-exit={status} style={{ '--tone': color }}>
        <Icon size={16} strokeWidth={2.5} />
        {entries.length > 1 && <sup>{entries.length}</sup>}
        {isExit && (
          <>
            <i className="exit-leader" />
            <div className="exit-label">
              {entries
                .filter((e) => e.type === 'exit')
                .map((e, i) => (
                  <span key={i} data-raid-exit={extracts?.state(e)}>
                    {e.title}
                  </span>
                ))}
            </div>
          </>
        )}
      </div>,
    )
    const marker = L.marker(latlng(p), {
      icon: icon(html),
      title: entries
        .map((e) => e.title)
        .slice(0, 6)
        .join(' · '),
      zIndexOffset: isExit ? 500 : p.type === 'quest' ? 900 : 0,
    })
    if (p.type === 'quest') marker.on('click', () => openGoals(entries))
    else
      marker.bindPopup(() => popup(entries, location, extracts), {
        maxWidth: 280,
        minWidth: 195,
        autoPanPadding: [75, 88],
      })
    marker.addTo(layer)
  }
}
export function MapView({
  onProgress,
  profileKey,
  liveExits,
  onChooseExit,
  heatPoints,
  location,
  points,
  nearby,
  api,
  filters,
  side,
  floor,
  route,
  current,
  onSeek,
  follow,
  stale,
  onMove,
  onBackground,
  selected,
}) {
  const ref = useRef(null)
  const [zoom, setZoom] = useState(0)
  const [size, setSize] = useState(0)
  const position = route[current]
  const snapshot = filters.exit && !onSeek && !heatPoints ? liveExits : null
  const extracts = useMemo(() => matchRaidExits(points, side, snapshot), [points, side, snapshot])
  const selectedPopup = useRef(null)
  // Keep the popup independent of Leaflet's marker layer. Changing a count
  // redraws the layer, but the popup stays open until its last goal is done.
  const [goals, setGoals] = useState(null)
  function openGoals(entries) {
    const node = document.createElement('div')
    const target = L.popup({ minWidth: 214, maxWidth: 282, autoPanPadding: [75, 88] })
      .setLatLng(latlng(entries[0]))
      .setContent(node)
      .on('remove', () => setGoals((old) => (old?.target === target ? null : old)))
      .openOn(api.current.map)
    setGoals({ entries, node, target, profileKey })
    return target
  }
  const shownGoals = useMemo(() => {
    if (!goals || !filters.quest || goals.profileKey !== profileKey) return []
    return goals.entries
      .map((entry) =>
        points.find(
          (p) =>
            p.type === 'quest' &&
            p.id === entry.id &&
            p.objectiveId === entry.objectiveId &&
            p.x === entry.x &&
            p.z === entry.z &&
            p.y === entry.y,
        ),
      )
      .filter(Boolean)
  }, [goals, points, filters.quest, profileKey])
  useLayoutEffect(() => {
    if (!goals) return
    if (shownGoals.length) goals.target.update()
    else goals.target.remove()
  }, [shownGoals])
  useEffect(() => {
    const map = L.map(ref.current, {
      crs: L.CRS.Simple,
      attributionControl: false,
      zoomControl: false,
      zoomSnap: 0,
      zoomDelta: 0.65,
      minZoom: -3.2,
      maxZoom: 6,
      maxBounds: L.latLngBounds(location.bounds).pad(1.5),
      maxBoundsViscosity: 1,
      wheelPxPerZoomLevel: 115,
      preferCanvas: true,
    })
    const fit = () =>
      map.fitBounds(
        location.id === 'customs'
          ? [
              [-338, -372],
              [237, 698],
            ]
          : location.bounds,
        { paddingTopLeft: [32, 64], paddingBottomRight: [52, 56], animate: false },
      )
    fit()
    const ground = baseMap(map, location)
    const markers = L.layerGroup().addTo(map),
      track = L.layerGroup().addTo(map)
    const focus = (p) => map.setView(latlng(p), Math.max(map.getZoom(), 2.45), { animate: false })
    api.current = { map, ground, markers, track, fit, focus }
    map.on('zoomend', () => setZoom(map.getZoom()))
    map.on('moveend', () => layoutExitLabels(map))
    setZoom(map.getZoom())
    map.on('click', onBackground)
    map.on('mousemove', (e) => onMove(e.latlng))
    map.on('mouseout', () => onMove(null))
    map.on('dragstart', () => api.current.stopFollowing?.())
    let prevWidth = 0
    const observer = new ResizeObserver(() => {
      if (!ref.current?.isConnected) return
      map.invalidateSize({ pan: false })
      if (!prevWidth || map.getZoom() < 1.25) fit()
      prevWidth = ref.current.clientWidth
      setSize(prevWidth)
    })
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      map.remove()
    }
  }, [])
  useEffect(() => {
    if (!heatPoints?.length) return
    const layer = addHeat(api.current.map, location, heatPoints)
    return () => layer?.remove()
  }, [heatPoints, location])
  useEffect(() => {
    const { map, ground, markers } = api.current
    ground(floor)
    drawPoints(map, markers, filters, floor, side, points, location, nearby, extracts, openGoals)
    layoutExitLabels(map)
  }, [zoom, filters, side, floor, size, points, nearby, extracts])
  useEffect(() => {
    if (!position?.live || !filters.ping || Date.now() - position.at > 1400) return
    const ring = L.marker(latlng(position), {
      icon: icon('<div class="shotPing"></div>', 40),
      keyboard: false,
      interactive: false,
      zIndexOffset: 2999,
    }).addTo(api.current.map)
    const id = setTimeout(() => ring.remove(), 1500)
    return () => {
      clearTimeout(id)
      ring.remove()
    }
  }, [position, filters.ping])
  useEffect(() => {
    const { map, track } = api.current
    track.clearLayers()
    if (!position) return
    if (filters.path && route.length > 1) {
      const line = route.map(latlng)
      L.polyline(line, { weight: 5, color: '#121715', opacity: 0.8, interactive: false }).addTo(
        track,
      )
      if (current < line.length - 1)
        L.polyline(line.slice(current), {
          weight: 2.4,
          color: '#b7c3ca',
          dashArray: '4 6',
          opacity: 0.8,
          interactive: false,
        }).addTo(track)
      if (current > 0)
        L.polyline(line.slice(0, current + 1), {
          weight: 2.4,
          color: '#ffc15e',
          dashArray: '6 5',
          opacity: 1,
          interactive: false,
        }).addTo(track)
      route.forEach((p, index) => {
        if (index === current) return
        const dot = L.circleMarker(latlng(p), {
          radius: onSeek ? 5 : 3.6,
          color: '#242019',
          weight: 1.5,
          fillColor: index > current ? '#b7c3ca' : '#ffca69',
          fillOpacity: 1,
          interactive: !!onSeek,
        }).addTo(track)
        if (onSeek)
          dot
            .bindTooltip(index + 1 + ' · ' + new Date(p.at).toLocaleTimeString(locale))
            .on('click', () => onSeek(index))
      })
    }
    const pointer = renderToStaticMarkup(
      <div
        style={{ transform: 'rotate(' + position.angle + 'deg)' }}
        className={'player' + (stale ? ' old' : '')}
      >
        <svg viewBox="0 0 42 42">
          <path
            d="M21 3L35 35L21 29L7 35Z"
            fill="currentColor"
            stroke="#181d1c"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </svg>
      </div>,
    )
    L.marker(latlng(position), {
      icon: icon(pointer, 42),
      interactive: false,
      keyboard: false,
      zIndexOffset: 3000,
    }).addTo(track)
  }, [route, current, filters.path, stale])
  useEffect(() => {
    if (position && follow)
      api.current.map.panTo(latlng(position), { animate: true, duration: 0.25 })
    else if (position && onSeek)
      api.current.map.panInside(latlng(position), {
        paddingTopLeft: [55, 80],
        paddingBottomRight: [65, 54],
        animate: false,
      })
  }, [position, follow])
  useEffect(() => {
    if (!selected) return
    const { map, focus } = api.current
    focus(selected)
    if (
      selected.type === 'quest' &&
      points.some((p) => p.id === selected.id && p.objectiveId === selected.objectiveId)
    ) {
      const target = openGoals([selected])
      return () => target.remove()
    }
    const target = L.popup({ maxWidth: 280, minWidth: 200, autoPanPadding: [75, 88] })
      .setLatLng(latlng(selected))
      .setContent(popup([selected], location, extracts))
      .openOn(map)
    selectedPopup.current = target
    return () => {
      selectedPopup.current = null
      target.remove()
    }
  }, [selected])
  useEffect(() => {
    // A refreshed exit list must not pull the map back to a search result.
    if (selected?.type === 'exit' && selectedPopup.current?.isOpen())
      selectedPopup.current.setContent(popup([selected], location, extracts))
  }, [extracts])
  const scale = 2 ** zoom
  const metres = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]
    .filter((d) => d * scale <= 122)
    .at(-1)
  return (
    <>
      <div className="map" ref={ref} />
      {goals &&
        createPortal(
          <div className="descriptions questPopup">
            {shownGoals.map((p, index) => (
              <div key={index}>
                <small style={{ color: types.quest[2] }}>
                  {types.quest[0]} · {floorLabel(p, location)}
                </small>
                <b>{p.title}</b>
                <span>{p.hint}</span>
                <ObjectiveProgress {...p} questId={p.id} onProgress={onProgress} />
              </div>
            ))}
          </div>,
          goals.node,
        )}
      {extracts && <RaidExits data={extracts} choose={onChooseExit} />}
      <div className="mapBtns surface">
        <button title={t('Приблизить', 'Zoom in')} onClick={() => api.current.map.zoomIn(0.7)}>
          <Plus />
        </button>
        <button title={t('Отдалить', 'Zoom out')} onClick={() => api.current.map.zoomOut(0.7)}>
          <Minus />
        </button>
        <button
          title={t('Вся карта', 'Fit map')}
          onClick={() => {
            api.current.stopFollowing()
            api.current.fit()
          }}
        >
          <Scan />
        </button>
        <button
          title={t('Следить за позицией', 'Follow position')}
          className={follow ? 'gold' : ''}
          disabled={!position}
          onClick={() => api.current.locate()}
        >
          <LocateFixed />
        </button>
      </div>
      <div className="ruler" style={{ width: metres * scale }}>
        {metres}
        {t(' м', ' m')}
      </div>
    </>
  )
}
