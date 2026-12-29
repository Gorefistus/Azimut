import { t, locale } from './i18n.mjs'
import React, { useState } from 'react'
import { Flag, MapPin, ChevronDown, X, Check, Navigation, RotateCcw } from 'lucide-react'
import { locations, normal } from './geo.mjs'
import { modes, states } from './journal.mjs'
import { JournalTabs, Kappa, SupplyView } from './supplies.jsx'
import { details } from './supplies.mjs'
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
  const [collection, toggle] = useState(false)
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
function QuestList({ planned, kappa, quests, location, profile, onChange, choose, visible, show }) {
  const [query, search] = useState('')
  const [filter, setFilter] = useState(planned ? 'planned' : 'active')
  const [expanded, expand] = useState('')
  const matches = quests.filter((q) =>
    kappa
      ? details(q.id)?.kappa
      : query.trim()
        ? normal(q.title).includes(normal(query))
        : filter === 'planned'
          ? q.status === 'active' && questMaps(q).has(location.id)
          : filter === 'all' || (filter === 'here' ? q.targets.length > 0 : q.status === filter),
  )
  if (kappa)
    matches.sort(
      (a, b) =>
        Number(!!details(a.id).collector) - Number(!!details(b.id).collector) ||
        details(a.id).level - details(b.id).level ||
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
                <button className="qTitle" aria-expanded={open} onClick={() => expand(open ? '' : q.id)}>
                  <ChevronDown size={14} />
                  <span>{q.title}</span>
                  {!kappa && details(q.id)?.kappa && (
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
                  {q.objectives.map(({ hint, points }, i) => (
                    <div key={i}>
                      <p>{hint}</p>
                      {[...new Set(points.map((p) => p.map))]
                        .filter((id) => id !== location.id)
                        .map((id) => (
                          <small key={id}>{locations[id].title} </small>
                        ))}
                      {q.targets
                        .filter((point) => point.hint === hint)
                        .map((point, j) => (
                          <button key={j} onClick={() => choose(point)}>
                            <Flag size={12} />
                            {t('Точка', 'Pin')} {j + 1}
                          </button>
                        ))}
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
              'Один справочник для всех режимов. Условия в игре могут отличаться.',
              'All modes share one quest list. In-game requirements may vary.',
            )
          : t(
              'Логи могут быть неполными. Новый статус из игры заменит ручную отметку.',
              'Game logs may be incomplete. New log entries override manual status updates.',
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
