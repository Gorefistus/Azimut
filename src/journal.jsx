import React, { useState } from 'react'
import { Flag, MapPin, ChevronDown, X, Check, Navigation, RotateCcw } from 'lucide-react'
import { locations, normal } from './geo.mjs'
import { modes, states } from './journal.mjs'
import { JournalTabs, Kappa, SupplyView } from './supplies.jsx'
import { details } from './supplies.mjs'
import { questMaps } from './hq.mjs'

export function Profile({ value, detected, locked, onChange }) {
  return (
    <label className="modeChoice" title="Режим игры">
      <select
        value={locked || value}
        disabled={!!locked}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Режим игры"
      >
        <option value="auto">Авто · {modes[detected] || 'нет данных'}</option>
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
        quest: 'Цели активных заданий',
        questAlerts: 'Уведомления о близких целях',
        ping: 'Пинг нового снимка',
        nearby: 'Ближайшие ориентиры',
        label: 'Подписи ориентиров',
        alerts: 'Начало и конец рейда',
        report: 'Итоги после рейда',
        autoSide: 'Выходы по роли из лога',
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
          Задания <small>{modes[mode]}</small>
        </div>
        <button onClick={close} title="Закрыть задания">
          <X size={17} />
        </button>
      </div>
      {seasonStart ? (
        <div className="seasonDate">
          Задания профиля с {new Date(seasonStart).toLocaleDateString('ru-RU')}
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
        a.title.localeCompare(b.title, 'ru'),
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
            placeholder="Поиск по всем заданиям"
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
              Взятые · {location.title}
            </button>
          )}
          <div className="switch questTabs">
            {Object.entries({ active: 'Взяты', here: 'На карте', done: 'Готовы', all: 'Все' }).map(
              ([key, title]) => (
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
              ),
            )}
          </div>
          <div className="questInfo">
            {query ? 'Найдено' : filter === 'here' ? location.title : 'Заданий'} · {matches.length}
            {!visible ? (
              <button className="gold" onClick={show}>
                Показать цели
              </button>
            ) : (
              <span>По логам и вручную</span>
            )}
          </div>
        </>
      )}
      <div className="questRows">
        {!matches.length && (
          <p>
            {query
              ? 'Ничего не найдено'
              : filter === 'active'
                ? 'Нет взятых заданий. Найди задание через поиск или открой вкладку «Все».'
                : 'В этом разделе пока нет заданий.'}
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
                  {!kappa && details(q.id)?.kappa && <small className="kappaBadge">Каппа</small>}
                </button>
                <select
                  aria-label={'Статус · ' + q.title}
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
                  <span>{q.missing ? 'Нет в справочнике' : 'Нет точек здесь'}</span>
                )}
                {q.manual ? (
                  <button title="Вернуть статус из логов" onClick={() => onChange(q.id, null)}>
                    <RotateCcw size={12} />
                    Вручную
                  </button>
                ) : (
                  <span>{profile?.[q.id] ? 'Из лога' : ''}</span>
                )}
              </div>
              {open && (
                <div className="objectives">
                  {q.missing && <p>Игра передала только идентификатор. Координаты неизвестны.</p>}
                  {q.objectives.map(({ hint, points }, i) => (
                    <div key={i}>
                      <p>{hint}</p>
                      {[...new Set(points.map((p) => p.map))]
                        .filter((id) => id !== location.id)
                        .map((id) => (
                          <small key={id}>{locations[id].title} </small>
                        ))}
                      {q.targets
                        .filter((t) => t.hint === hint)
                        .map((t, j) => (
                          <button key={j} onClick={() => choose(t)}>
                            <Flag size={12} />
                            Точка {j + 1}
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
          ? 'Один справочник для всех режимов. Условия в игре могут отличаться.'
          : 'Логи могут быть неполными. Новый статус из игры заменит ручную отметку.'}
      </p>
    </>
  )
}
export function Nearby({ items, position, choose }) {
  if (!items.length) return null
  return (
    <div className="surface nearby">
      <small>Ближайшие ориентиры</small>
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
          <b>{Math.round(p.distance)} м</b>
        </button>
      ))}
    </div>
  )
}
