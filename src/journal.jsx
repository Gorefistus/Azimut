import { t, locale } from './i18n.mjs'
import React, { useState } from 'react'
import {
  Flag,
  MapPin,
  ChevronDown,
  X,
  Check,
  Navigation,
  RotateCcw,
  Minus,
  Plus,
} from 'lucide-react'
import { locations, normal } from './geo.mjs'
import { modes, states } from './journal.mjs'
import { JournalTabs, Kappa, SupplyView } from './supplies.jsx'
import { questMaps } from './hq.mjs'

export function Profile({ value, detected, locked, onChange }) {
  return (
    <label className="modeChoice" title={t('Режим игры', 'Game mode')}>
      <select
        value={locked || value}
        disabled={!!locked}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t('Режим игры', 'Game mode')}
      >
        <option value="auto">
          {t('Авто', 'Auto')} · {modes[detected] || t('нет данных', 'unknown')}
        </option>
        {Object.entries(modes).map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
export function DisplayOptions({ filters, onToggle }) {
  return (
    <div className="displayOptions">
      {Object.entries({
        quest: t('Цели активных заданий', 'Active quest objectives'),
        questAlerts: t('Уведомления о близких целях', 'Nearby objective alerts'),
        ping: t('Пинг нового снимка', 'Ping on new screenshot'),
        nearby: t('Ближайшие ориентиры', 'Nearby landmarks'),
        label: t('Подписи ориентиров', 'Landmark labels'),
        alerts: t('Начало и конец рейда', 'Raid start and end alerts'),
        report: t('Итоги после рейда', 'Raid summary'),
        autoSide: t('Выходы по роли из лога', 'Filter extracts by raid role'),
      }).map(([key, title]) => (
        <button
          key={key}
          type="button"
          className="row"
          role="switch"
          aria-checked={filters[key]}
          onClick={() => onToggle(key)}
        >
          {title}
          <i className={filters[key] ? 'checked' : ''}>
            {filters[key] && <Check size={14} strokeWidth={3} />}
          </i>
        </button>
      ))}
    </div>
  )
}
export function QuestPanel(props) {
  const { mode, quests, seasonStart, close } = props
  const [tab, setTab] = useState('journal')
  const [listCollector, toggle] = useState(false)
  const collection = listCollector && quests.some((q) => q.kit?.collector)
  return (
    <aside className="surface questPanel">
      <div className="panelTitle">
        <div>
          {t('Задания', 'Quests')} <small>{modes[mode]}</small>
        </div>
        <button onClick={close} title={t('Закрыть задания', 'Close quests')}>
          <X size={17} />
        </button>
      </div>
      {seasonStart ? (
        <div className="seasonDate">
          {t('Задания профиля с', 'Profile quests since')}{' '}
          {new Date(seasonStart).toLocaleDateString(locale)}
        </div>
      ) : null}
      <JournalTabs tab={tab} setTab={setTab} />
      {tab === 'kappa' && <Kappa {...{ quests, collection, toggle }} />}
      {tab === 'journal' || (tab === 'kappa' && !collection) ? (
        <QuestList
          key={tab}
          {...props}
          planned={tab === 'journal' && props.planned}
          kappa={tab === 'kappa'}
        />
      ) : (
        <SupplyView key={tab} tab={tab} {...props} />
      )}
    </aside>
  )
}
export function ObjectiveProgress({ questId, objectiveId, count, progress, hint, onProgress }) {
  if (!objectiveId || !onProgress) return null
  const complete = progress === count
  const set = (value) => {
    if (!Number.isFinite(value)) return
    const n = Math.min(count, Math.max(0, Math.floor(value)))
    if (n !== progress) onProgress(questId, objectiveId, n)
  }
  const action = complete
    ? t('Снять отметку', 'Mark incomplete')
    : t('Отметить выполненной', 'Mark complete')
  return (
    <div className={'objectiveProgress' + (complete ? ' complete' : '')}>
      <button
        className="objectiveCheck"
        role="checkbox"
        aria-checked={complete || (progress > 0 ? 'mixed' : false)}
        aria-label={action + ' · ' + hint}
        title={action}
        onClick={() => set(complete ? 0 : count)}
      >
        <i>
          {complete ? (
            <Check size={14} strokeWidth={3} />
          ) : progress > 0 ? (
            <Minus size={13} />
          ) : null}
        </i>
        {t('Выполнено', 'Completed')}
      </button>
      {count > 1 && (
        <div className="objectiveCount">
          <button
            disabled={!progress}
            aria-label={t('Уменьшить прогресс', 'Decrease progress') + ' · ' + hint}
            onClick={() => set(progress - 1)}
          >
            <Minus size={13} />
          </button>
          <input
            key={progress}
            type="number"
            min={0}
            max={count}
            defaultValue={progress}
            style={{ width: Math.max(4, String(count).length + 2) + 'ch' }}
            aria-label={t('Прогресс цели', 'Objective progress') + ' · ' + hint}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => {
              const next = e.currentTarget.valueAsNumber
              e.currentTarget.value = String(progress)
              set(next)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.stopPropagation()
                if (e.key === 'Escape') e.currentTarget.value = String(progress)
                e.currentTarget.blur()
              }
            }}
          />
          <span>/ {count}</span>
          <button
            disabled={complete}
            aria-label={t('Увеличить прогресс', 'Increase progress') + ' · ' + hint}
            onClick={() => set(progress + 1)}
          >
            <Plus size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
function QuestList({
  planned,
  kappa,
  quests,
  location,
  profile,
  onChange,
  onProgress,
  choose,
  visible,
  show,
}) {
  const [query, search] = useState('')
  const [filter, setFilter] = useState(planned ? 'planned' : 'active')
  const [expanded, expand] = useState('')
  const matches = quests.filter((q) =>
    kappa
      ? q.kit?.kappa
      : query.trim()
        ? normal(q.title).includes(normal(query))
        : filter === 'planned'
          ? q.status === 'active' && (q.id === expanded || questMaps(q).has(location.id))
          : filter === 'all' ||
            (filter === 'here' ? q.id === expanded || q.targets.length > 0 : q.status === filter),
  )
  if (kappa)
    matches.sort(
      (a, b) =>
        Number(!!a.kit.collector) - Number(!!b.kit.collector) ||
        (a.kit.level || 0) - (b.kit.level || 0) ||
        a.title.localeCompare(b.title, locale),
    )
  else
    matches.sort(
      (a, b) =>
        Number(!!b.targets.length) - Number(!!a.targets.length) ||
        Number(b.status === 'active') - Number(a.status === 'active') ||
        b.at - a.at,
    )
  return (
    <>
      {!kappa && (
        <>
          <input
            placeholder={t('Поиск по всем заданиям', 'Search all quests')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {planned && (
            <button
              className={'planFocus ' + (filter === 'planned' && !query ? 'gold' : '')}
              onClick={() => {
                search('')
                expand('')
                setFilter('planned')
              }}
            >
              <MapPin size={14} />
              {t('Взятые', 'Active')} · {location.title}
            </button>
          )}
          <div className="switch questTabs">
            {Object.entries({
              active: t('Взяты', 'Active'),
              here: t('На карте', 'On map'),
              done: t('Готовы', 'Done'),
              all: t('Все', 'All'),
            }).map(([key, title]) => (
              <button
                key={key}
                className={!query && filter === key ? 'chosen' : ''}
                onClick={() => {
                  search('')
                  expand('')
                  setFilter(key)
                }}
              >
                {title}
              </button>
            ))}
          </div>
          <div className="questInfo">
            {query
              ? t('Найдено', 'Results')
              : filter === 'here'
                ? location.title
                : t('Заданий', 'Quests')}{' '}
            · {matches.length}
            {!visible ? (
              <button className="gold" onClick={show}>
                {t('Показать цели', 'Show objectives')}
              </button>
            ) : (
              <span>{t('По логам и вручную', 'Logs and manual updates')}</span>
            )}
          </div>
        </>
      )}
      <div className="questRows">
        {!matches.length && (
          <p>
            {query
              ? t('Ничего не найдено', 'No matches')
              : filter === 'active'
                ? t(
                    'Нет взятых заданий. Найди задание через поиск или открой вкладку «Все».',
                    'No active quests. Search for a quest or open the All tab.',
                  )
                : t('В этом разделе пока нет заданий.', 'No quests here yet.')}
          </p>
        )}
        {matches.map((q) => {
          const open = q.id === expanded
          return (
            <div key={q.id} className={'questRow ' + q.status}>
              <div className="qTop">
                <button
                  className="qTitle"
                  aria-expanded={open}
                  onClick={() => expand(open ? '' : q.id)}
                >
                  <ChevronDown size={14} />
                  <span>{q.title}</span>
                  {!kappa && q.kit?.kappa && (
                    <small className="kappaBadge">{t('Каппа', 'Kappa')}</small>
                  )}
                </button>
                <select
                  aria-label={t('Статус · ', 'Status · ') + q.title}
                  value={q.status}
                  onChange={(e) => onChange(q.id, e.target.value)}
                >
                  {Object.entries(states).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="qMeta">
                {q.targets.length > 0 ? (
                  <button onClick={() => choose(q.targets[0])}>
                    <MapPin size={13} />
                    {location.title} · {q.targets.length}
                  </button>
                ) : (
                  <span>
                    {q.missing
                      ? t('Нет в справочнике', 'Not in catalog')
                      : t('Нет точек здесь', 'No pins here')}
                  </span>
                )}
                {q.status === 'active' && q.objectives.length > 0 && (
                  <span className="objectiveTotal">
                    {t('Цели', 'Goals')} · {q.objectives.filter((o) => o.complete).length}/
                    {q.objectives.length}
                  </span>
                )}
                {q.manual ? (
                  <button
                    title={t('Вернуть статус из логов', 'Restore status from logs')}
                    onClick={() => onChange(q.id, null)}
                  >
                    <RotateCcw size={12} />
                    {t('Вручную', 'Manual')}
                  </button>
                ) : (
                  <span>{profile?.[q.id] ? t('Из лога', 'From log') : ''}</span>
                )}
              </div>
              {open && (
                <div className="objectives">
                  {q.missing && (
                    <p>
                      {t(
                        'Игра передала только идентификатор. Координаты неизвестны.',
                        'The game logged only the quest ID. Coordinates are unknown.',
                      )}
                    </p>
                  )}
                  {q.objectives.map(({ id, hint, points, count, progress, complete }, i) => (
                    <div key={id || i} className={'objectiveRow' + (complete ? ' complete' : '')}>
                      <p>{hint}</p>
                      {[...new Set(points.map((p) => p.map))]
                        .filter((id) => id !== location.id)
                        .map((id) => (
                          <small key={id}>{locations[id].title} </small>
                        ))}
                      {q.targets
                        .filter((point) => (id ? point.objectiveId === id : point.hint === hint))
                        .map((point, j) => (
                          <button key={j} onClick={() => choose(point)}>
                            <Flag size={12} />
                            {t('Точка', 'Pin')} {j + 1}
                          </button>
                        ))}
                      {q.status === 'active' && (
                        <ObjectiveProgress
                          {...{ questId: q.id, objectiveId: id, count, progress, hint, onProgress }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p>
        {kappa
          ? t(
              'Требования Каппы зависят от режима. В справочнике могут быть не все задания.',
              'Kappa requirements vary by mode. The catalog may be incomplete.',
            )
          : t(
              'Цели отмечай вручную. Статус задания обновляется отдельно по логам.',
              'Mark objectives manually. Quest status updates separately from game logs.',
            )}
      </p>
    </>
  )
}
export function Nearby({ items, position, choose }) {
  if (!items.length) return null
  return (
    <div className="surface nearby">
      <small>{t('Ближайшие ориентиры', 'Nearby landmarks')}</small>
      {items.map((p) => (
        <button key={p.title} onClick={() => choose(p)} title={p.hint || p.title}>
          <Navigation
            size={14}
            style={{
              transform:
                'rotate(' +
                ((Math.atan2(p.x - position.x, p.z - position.z) * 180) / Math.PI - 45) +
                'deg)',
            }}
          />
          <span>{p.title}</span>
          <b>
            {Math.round(p.distance)}
            {t(' м', ' m')}
          </b>
        </button>
      ))}
    </div>
  )
}
