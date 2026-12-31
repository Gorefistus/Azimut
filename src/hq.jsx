import { outcomeOf, defaultLabel } from './outcomes.mjs'
import { t, locale } from './i18n.mjs'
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
import { HiddenSupplies, hideHint, hideKeyHint } from './supplies.jsx'
import { CombatTotals } from './ocr.jsx'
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
        {t('Посещения', 'Visits')}
      </button>
      <button
        aria-pressed={value === 'deaths'}
        title={t(
          'Последние снимки рейдов с исходом «Погиб»',
          'Last screenshot from each raid where you were killed',
        )}
        onClick={() => change('deaths')}
      >
        <Skull size={14} />
        {t('Гибели', 'Deaths')}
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
            {kind === 'deaths'
              ? t('Последние снимки перед гибелью', 'Last screenshots before death')
              : t('Снимки', 'Screenshots')}{' '}
            · {points.length}
          </span>
          <small>{t('Реже', 'Low')}</small>
          <i />
          <small>{t('Чаще', 'High')}</small>
        </>
      ) : (
        <span>
          {kind === 'deaths'
            ? t('Нет маршрутов с исходом «Погиб»', 'No routes ending in death')
            : t('Нет снимков за этот период', 'No screenshots in this period')}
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
        {t('Тепловая карта', 'Heatmap')}
        <select
          aria-label={t('Период тепловой карты', 'Heatmap period')}
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          {Object.entries(periods).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button title={t('Скрыть тепловую карту', 'Hide heatmap')} onClick={hide}>
          <X size={15} />
        </button>
      </div>
      <HeatSwitch value={kind} change={setKind} />
      <HeatLegend kind={kind} points={points} />
    </div>
  )
}
function PackingList({ items, keys, skipped, marks, savePacking, visibility }) {
  if (!items.length && !keys.length && !skipped.length) return null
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
            title={[
              ...row.parts.map((p) => p.quest + ' × ' + p.count),
              ...(row.options || []),
              hideHint,
            ].join('\n')}
            onClick={() => savePacking(adjustItems(row, full ? 0 : row.count))}
            onContextMenu={(event) => visibility.hide(event, row)}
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
          title={[...row.titles, hideKeyHint].join('\n')}
          onContextMenu={(event) => visibility.hide(event, row)}
          onClick={() => savePacking({ [row.id]: marks[row.id] ? 0 : 1 })}
        >
          {marks[row.id] ? <Check size={14} /> : <KeyRound size={14} />}
          {row.locks.map((k) => k.title).join(t(' или ', ' or '))}
          {row.optional ? t(' · по желанию', ' · optional') : ''}
        </button>
      ))}
      {skipped.length > 0 && <HiddenSupplies rows={skipped} visibility={visibility} />}
    </div>
  )
}
export function Headquarters({
  marks,
  savePacking,
  visibility,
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
  const date = new Date(midnight).toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return (
    <div className="headquarters">
      <div className="hqWrap">
        <div className="hqHeading">
          <h1>{t('Штаб', 'HQ')}</h1>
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
            label={t('Рейды', 'Raids')}
            value={runs.length}
            hint={
              t('ЧВК · ', 'PMC · ') +
              runs.filter((r) => r.Side === 'pmc').length +
              t('　Дикий · ', '　Scav · ') +
              runs.filter((r) => r.Side === 'scav').length
            }
          />
          <Stat
            icon={ShieldCheck}
            label={t('Выживаемость', 'Survival rate')}
            value={known ? Math.round((survived * 100) / known) + '%' : '—'}
            hint={
              known
                ? t(
                    `Выжил · ${survived} из ${known} учтённых`,
                    `${survived} survived · ${known} counted`,
                  )
                : t('Нет подтверждённых исходов', 'No confirmed outcomes')
            }
          />
          <Stat
            icon={Timer}
            label={t('В рейдах', 'Time in raids')}
            value={
              minutes >= 60
                ? Math.floor(minutes / 60) + t(' ч ', ' h ') + (minutes % 60) + t(' мин', ' min')
                : minutes + t(' мин', ' min')
            }
            hint={
              runs.length
                ? t('В среднем ', 'Average · ') +
                  Math.round(duration / runs.length / 60000) +
                  t(' мин', ' min')
                : t('По журналу игры', 'From game logs')
            }
          />
          <Stat
            icon={Route}
            label={t('Путь по снимкам', 'Tracked distance')}
            value={
              !routes
                ? '—'
                : length >= 1000
                  ? (length / 1000).toLocaleString(locale, { maximumFractionDigits: 2 }) +
                    t(' км', ' km')
                  : Math.round(length) + t(' м', ' m')
            }
            hint={t('Маршрутов от 2 точек · ', 'Routes with 2+ points · ') + routes}
          />
        </div>
        <CombatTotals runs={runs} />
        <div className="hqMiddle">
          <div className="hqCard heatCard">
            <div className="hqTitle">
              <Flame />
              {t('Тепловая карта', 'Heatmap')} <HeatSwitch value={kind} change={setKind} />
            </div>
            {map ? (
              <>
                <div className="heatPreview">
                  <RoutePreview location={locations[map]} points={pts} heat />
                  <select
                    aria-label={t('Локация тепловой карты', 'Heatmap location')}
                    value={map}
                    onChange={(e) => setHeatMap(e.target.value)}
                  >
                    {maps.map((id) => (
                      <option key={id} value={id}>
                        {locations[id].title}
                      </option>
                    ))}
                  </select>
                  <button
                    title={t('Развернуть тепловую карту', 'Expand heatmap')}
                    onClick={() => openHeat(map)}
                  >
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
                {t('За этот период нет снимков.', 'No screenshots in this period.')}
                <br />
                {t(
                  'Выбери другой период или сделай снимок в рейде.',
                  'Pick another period or take a screenshot in a raid.',
                )}
              </div>
            )}
          </div>
          <div className="hqCard hqPlans">
            <div className="hqTitle">
              <Flag />
              {t('Куда пойти', 'Where to go')}
              <button onClick={openQuests}>
                {t('Взято', 'Active')} · {activeCount}
                <ChevronRight size={15} />
              </button>
            </div>
            {ranks.length ? (
              <div className="hqRanks">
                {ranks.map(({ map, titles, items, keys, skipped }) => (
                  <div key={map} className="hqRank" data-map={map}>
                    <button
                      className="hqRankOpen"
                      onClick={() => plan(map)}
                      title={titles.join('\n')}
                    >
                      <div>
                        <strong>{locations[map].title}</strong>
                        <i>
                          <b
                            style={{ width: (titles.length / ranks[0].titles.length) * 100 + '%' }}
                          />
                        </i>
                        {!items.length && !keys.length && !skipped.length && (
                          <small>{t('Брать ничего не нужно', 'Nothing to bring')}</small>
                        )}
                        <span>{titles.length}</span>
                        <ChevronRight size={16} />
                      </div>
                      <small>{titles.join(' · ')}</small>
                    </button>
                    <PackingList {...{ items, keys, skipped, marks, savePacking, visibility }} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="hqEmpty">
                <MapPin />
                {activeCount
                  ? t(
                      'У взятых заданий нет известных точек.',
                      'No known locations for your active quests.',
                    )
                  : t(
                      'Отметь взятые задания, чтобы выбрать локацию.',
                      'Mark quests as active to see where to go.',
                    )}
                <button onClick={openQuests}>
                  {t('Открыть задания', 'Open quests')}
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
            {ranks.length > 0 && (
              <div className="hqNote">
                {t(
                  'ЛКМ — взято · ПКМ — скрыть 1 шт. · Shift + ПКМ — весь остаток',
                  'Click to pack · Right-click to hide one · Shift + right-click to hide the stack',
                )}
              </div>
            )}
          </div>
        </div>
        <div className="hqCard hqRecent">
          <div className="hqTitle">
            <History />
            {t('Последние рейды', 'Recent raids')}
            {runs.length > 4 && (
              <button onClick={() => setMore(!more)}>
                {more
                  ? t('Свернуть', 'Show less')
                  : t('Все рейды · ', 'All raids · ') + runs.length}
                <ChevronRight size={15} />
              </button>
            )}
          </div>
          {!runs.length && (
            <div className="hqNote">
              {t('За этот период нет завершённых рейдов.', 'No completed raids in this period.')}
            </div>
          )}
          {runs.slice(0, more ? undefined : 4).map((r) => {
            const outcome = outcomeOf(r, results[r.Start])
            const automatic = !results[r.Start] && !!r.DefaultOutcome
            return (
              <button className="hqRun" key={r.Start} onClick={() => showReport(r)}>
                <time>
                  {new Date(r.Start).toLocaleString(locale, {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    hourCycle: 'h23',
                    minute: '2-digit',
                  })}
                </time>
                <strong>
                  {locations[r.Map]?.title || t('Локация неизвестна', 'Unknown location')}
                </strong>
                <span>{roles[r.Side] || '—'}</span>
                <span>
                  <Timer size={14} />
                  {raidStats(r).duration}
                </span>
                <span>
                  <Camera size={14} />
                  {r.Points?.length || 0}
                </span>
                <span className={'outcome ' + outcome} title={automatic ? defaultLabel : undefined}>
                  {outcomes[outcome] || t('Не указан', 'Unknown')}
                  {automatic ? ' *' : ''}
                </span>
                <ChevronRight size={16} />
              </button>
            )
          })}
          {runs
            .slice(0, more ? undefined : 4)
            .some((r) => r.DefaultOutcome && !results[r.Start]) && (
            <div className="hqNote">
              {t(
                '* Исход по умолчанию. Открой рейд, чтобы изменить его.',
                '* Default outcome. Open a raid to change it.',
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
