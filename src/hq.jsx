import React, { useState } from 'react'
import {
  Crosshair,
  Timer,
  Route,
  ShieldCheck,
  Flame,
  Flag,
  ChevronRight,
  Expand,
  History,
  MapPin,
  Package,
  KeyRound,
  Check,
  Camera,
  Skull,
  X,
} from 'lucide-react'
import { locations } from './geo.mjs'
import { periods } from './hq.mjs'
import { RoutePreview } from './map.jsx'
import { raidStats } from './report.mjs'
import { adjustItems, collected } from './supplies.mjs'
import './hq.css'

const noPoints = []
function Stat({ icon: Icon, label, value, hint }) {
  return (
    <div className="hqStat">
      <span>
        <Icon size={16} />
        {label}
      </span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </div>
  )
}
export function HeatSwitch({ value, change }) {
  return (
    <div className="hqChoice">
      <button aria-pressed={value === 'visits'} onClick={() => change('visits')}>
        Посещения
      </button>
      <button
        aria-pressed={value === 'deaths'}
        title="Последние снимки рейдов с исходом «Погиб»"
        onClick={() => change('deaths')}
      >
        <Skull size={14} />
        Гибели
      </button>
    </div>
  )
}
export function HeatLegend({ kind, points }) {
  return (
    <div className="heatScale">
      {points.length ? (
        <>
          <span>
            {kind === 'deaths' ? 'Последние снимки перед гибелью' : 'Снимки'} · {points.length}
          </span>
          <small>Реже</small>
          <i />
          <small>Чаще</small>
        </>
      ) : (
        <span>
          {kind === 'deaths' ? 'Нет маршрутов с исходом «Погиб»' : 'Нет снимков за этот период'}
        </span>
      )}
    </div>
  )
}
export function HeatPanel({ kind, setKind, period, setPeriod, points, hide }) {
  return (
    <div className="heatPanel surface">
      <div>
        <Flame size={17} />
        Тепловая карта
        <select
          aria-label="Период тепловой карты"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          {Object.entries(periods).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button title="Скрыть тепловую карту" onClick={hide}>
          <X size={15} />
        </button>
      </div>
      <HeatSwitch value={kind} change={setKind} />
      <HeatLegend kind={kind} points={points} />
    </div>
  )
}
function PackingList({ items, keys, marks, savePacking }) {
  if (!items.length && !keys.length) return null
  return (
    <div className="hqPacking">
      {items.map((row) => {
        const count = collected(row, marks),
          full = count === row.count
        return (
          <button
            key={row.id}
            className="hqItem"
            aria-pressed={full}
            title={[...row.parts.map((p) => p.quest + ' × ' + p.count), ...(row.options || [])].join(
              '\n',
            )}
            onClick={() => savePacking(adjustItems(row, full ? 0 : row.count))}
          >
            {full ? <Check size={14} /> : <Package size={14} />}
            {row.title}
            <b>{count && !full ? count + ' / ' + row.count : '×' + row.count}</b>
          </button>
        )
      })}
      {keys.map((row) => (
        <button
          key={row.id}
          className="hqKey"
          aria-pressed={!!marks[row.id]}
          title={row.titles.join('\n')}
          onClick={() => savePacking({ [row.id]: marks[row.id] ? 0 : 1 })}
        >
          {marks[row.id] ? <Check size={14} /> : <KeyRound size={14} />}
          {row.locks.map((k) => k.title).join(' или ')}
          {row.optional ? ' · по желанию' : ''}
        </button>
      ))}
    </div>
  )
}
export function Headquarters({
  marks,
  savePacking,
  stats,
  ranks,
  activeCount,
  period,
  setPeriod,
  kind,
  setKind,
  profile,
  openHeat,
  openQuests,
  plan,
  showReport,
  results,
  outcomes,
  roles,
  midnight,
  heatMap,
  setHeatMap,
}) {
  const { runs, byMap, duration, length, routes, survived, known } = stats
  const [more, setMore] = useState(false)
  const minutes = Math.floor(duration / 60000)
  const maps = Array.from(byMap.keys())
  const map = byMap.has(heatMap) ? heatMap : maps[0]
  const pts = byMap.get(map)?.[kind] || noPoints
  const date = new Date(midnight).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return (
    <div className="headquarters">
      <div className="hqWrap">
        <div className="hqHeading">
          <h1>Штаб</h1>
          <time>{date}</time>
          <div className="hqChoice">
            {Object.entries(periods).map(([id, name]) => (
              <button key={id} aria-pressed={period === id} onClick={() => setPeriod(id)}>
                {name}
              </button>
            ))}
          </div>
          {profile}
        </div>
        <div className="hqStats">
          <Stat
            icon={Crosshair}
            label="Рейды"
            value={runs.length}
            hint={
              'ЧВК · ' +
              runs.filter((r) => r.Side === 'pmc').length +
              '　Дикий · ' +
              runs.filter((r) => r.Side === 'scav').length
            }
          />
          <Stat
            icon={ShieldCheck}
            label="Выживаемость"
            value={known ? Math.round((survived * 100) / known) + '%' : '—'}
            hint={
              known
                ? 'Выжил · ' + survived + ' из ' + known + ' с известным исходом'
                : 'Нет подтверждённых исходов'
            }
          />
          <Stat
            icon={Timer}
            label="В рейдах"
            value={
              minutes >= 60
                ? Math.floor(minutes / 60) + ' ч ' + (minutes % 60) + ' мин'
                : minutes + ' мин'
            }
            hint={
              runs.length
                ? 'В среднем ' + Math.round(duration / runs.length / 60000) + ' мин'
                : 'По журналу игры'
            }
          />
          <Stat
            icon={Route}
            label="Путь по снимкам"
            value={
              !routes
                ? '—'
                : length >= 1000
                  ? (length / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' км'
                  : Math.round(length) + ' м'
            }
            hint={'Маршрутов от 2 точек · ' + routes}
          />
        </div>
        <div className="hqMiddle">
          <div className="hqCard heatCard">
            <div className="hqTitle">
              <Flame />
              Тепловая карта <HeatSwitch value={kind} change={setKind} />
            </div>
            {map ? (
              <>
                <div className="heatPreview">
                  <RoutePreview location={locations[map]} points={pts} heat />
                  <select
                    aria-label="Локация тепловой карты"
                    value={map}
                    onChange={(e) => setHeatMap(e.target.value)}
                  >
                    {maps.map((id) => (
                      <option key={id} value={id}>
                        {locations[id].title}
                      </option>
                    ))}
                  </select>
                  <button title="Развернуть тепловую карту" onClick={() => openHeat(map)}>
                    <Expand size={18} />
                  </button>
                  <small>
                    {locations[map].file ? '© Shebuka · ' : '© '}tarkov.dev · CC BY-NC-SA 4.0
                  </small>
                </div>
                <HeatLegend kind={kind} points={pts} />
              </>
            ) : (
              <div className="hqEmpty">
                <Camera />
                За этот период нет снимков.
                <br />
                Выбери другой период или сделай снимок в рейде.
              </div>
            )}
          </div>
          <div className="hqCard hqPlans">
            <div className="hqTitle">
              <Flag />
              Куда пойти
              <button onClick={openQuests}>
                Взято · {activeCount}
                <ChevronRight size={15} />
              </button>
            </div>
            {ranks.length ? (
              <div className="hqRanks">
                {ranks.map(({ map, titles, items, keys }) => (
                  <div key={map} className="hqRank" data-map={map}>
                    <button className="hqRankOpen" onClick={() => plan(map)} title={titles.join('\n')}>
                      <div>
                        <strong>{locations[map].title}</strong>
                        <i>
                          <b style={{ width: (titles.length / ranks[0].titles.length) * 100 + '%' }} />
                        </i>
                        {!items.length && !keys.length && <small>Брать ничего не нужно</small>}
                        <span>{titles.length}</span>
                        <ChevronRight size={16} />
                      </div>
                      <small>{titles.join(' · ')}</small>
                    </button>
                    <PackingList {...{ items, keys, marks, savePacking }} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="hqEmpty">
                <MapPin />
                {activeCount
                  ? 'У взятых заданий нет известных точек.'
                  : 'Отметь взятые задания, чтобы выбрать локацию.'}
                <button onClick={openQuests}>
                  Открыть задания
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
            {ranks.length > 0 && (
              <div className="hqNote">Нажми на предмет или ключ, чтобы отметить его как взятый.</div>
            )}
          </div>
        </div>
        <div className="hqCard hqRecent">
          <div className="hqTitle">
            <History />
            Последние рейды
            {runs.length > 4 && (
              <button onClick={() => setMore(!more)}>
                {more ? 'Свернуть' : 'Все рейды · ' + runs.length}
                <ChevronRight size={15} />
              </button>
            )}
          </div>
          {!runs.length && <div className="hqNote">За этот период нет завершённых рейдов.</div>}
          {runs.slice(0, more ? undefined : 4).map((r) => {
            const outcome = results[r.Start] || r.Outcome
            return (
              <button className="hqRun" key={r.Start} onClick={() => showReport(r)}>
                <time>
                  {new Date(r.Start).toLocaleString('ru-RU', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                <strong>{locations[r.Map]?.title || 'Локация неизвестна'}</strong>
                <span>{roles[r.Side] || '—'}</span>
                <span>
                  <Timer size={14} />
                  {raidStats(r).duration}
                </span>
                <span>
                  <Camera size={14} />
                  {r.Points?.length || 0}
                </span>
                <span className={'outcome ' + (outcome || '')}>{outcomes[outcome] || 'Не указан'}</span>
                <ChevronRight size={16} />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
