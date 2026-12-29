import React, { useMemo, useState } from 'react'
import { Check, KeyRound, MapPin, Minus, Plus, Package, ShieldCheck, ListChecks } from 'lucide-react'
import { locations, normal } from './geo.mjs'
import { details, supplies, collected, adjustItems } from './supplies.mjs'
import './supplies.css'
export function JournalTabs({ tab, setTab }) {
  return (
    <div className="kitTabs">
      {[
        ['journal', 'Журнал', ListChecks],
        ['kappa', 'Каппа', ShieldCheck],
        ['items', 'Предметы', Package],
        ['keys', 'Ключи', KeyRound],
      ].map(([id, label, Icon]) => (
        <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id}>
          <Icon size={15} />
          {label}
        </button>
      ))}
    </div>
  )
}
export function Kappa({ quests, collection, toggle }) {
  const required = quests.filter((q) => details(q.id)?.kappa)
  const done = required.filter((q) => q.status === 'done').length
  const collector = required.find((q) => details(q.id).collector)
  return (
    <div className="kappaSummary">
      <div>
        <strong>Путь к Каппе</strong>
        <b>
          {done} / {required.length}
        </b>
      </div>
      <progress max={required.length} value={done} />
      <small>По справочнику tarkov.dev · «Коллекционер» с ур. {details(collector.id).level}</small>
      <div className="kitOptions">
        <button aria-pressed={!collection} onClick={() => toggle(false)}>
          Задания
        </button>
        <button aria-pressed={collection} onClick={() => toggle(true)}>
          Вещи коллекционера
        </button>
      </div>
    </div>
  )
}
function Tick({ checked, click, label }) {
  return (
    <button
      className="kitTick"
      role="checkbox"
      aria-label={label}
      aria-checked={checked}
      onClick={click}
    >
      {checked && <Check size={14} strokeWidth={3} />}
    </button>
  )
}
function Item({ row, marks, save }) {
  const count = collected(row, marks),
    full = count === row.count
  const update = (value) => save(adjustItems(row, value))
  return (
    <div className={'kitRow ' + (full ? 'packed' : '')}>
      <Tick label={row.title} checked={full} click={() => update(full ? 0 : row.count)} />
      <div>
        <strong>{row.title}</strong>
        <small>
          {row.fir && <em>Найдено в рейде</em>}
          {row.map && <em>{locations[row.map].title}</em>}
          {row.code.includes('+') && !row.options && <em>Любой вариант</em>}
        </small>
        {row.options && (
          <details className="kitAlternatives">
            <summary>Подходящие предметы · {row.options.length}</summary>
            {row.options.map((title, i) => (
              <small key={i}>{title}</small>
            ))}
          </details>
        )}
        {row.parts.map((p) => (
          <small key={p.id}>
            {p.quest} · {p.action}
            {row.parts.length > 1 ? ' × ' + p.count : ''}
          </small>
        ))}
      </div>
      <div className="kitCount">
        {row.count > 1 && (
          <button title="Убавить" disabled={!count} onClick={() => update(count - 1)}>
            <Minus size={13} />
          </button>
        )}
        <b>
          {count} / {row.count}
        </b>
        {row.count > 1 && (
          <button title="Добавить" disabled={full} onClick={() => update(count + 1)}>
            <Plus size={13} />
          </button>
        )}
      </div>
    </div>
  )
}
function KeyGroup({ row, marks, save, locate, locked }) {
  const label = row.locks.map((k) => k.title).join(' или ')
  const packed = !!marks[row.id]
  return (
    <div className={'kitRow ' + (packed ? 'packed' : '')}>
      <Tick label={label} checked={packed} click={() => save({ [row.id]: packed ? 0 : 1 })} />
      <div className="keyBody">
        {row.locks.length > 1 && <small>Подойдёт один из ключей</small>}
        {row.optional && <small>По желанию</small>}
        {row.locks.map((k) => (
          <div key={k.id}>
            <strong>{k.title}</strong>
            <div className="keyPlaces">
              {k.points.map((p, i) => (
                <button
                  key={i}
                  disabled={locked}
                  title={
                    locked ? 'Во время рейда доступна только текущая карта' : 'Показать замок на карте'
                  }
                  onClick={() =>
                    locate(row.map, {
                      ...p,
                      type: 'key',
                      title: k.title,
                      hint: 'Место применения · ' + row.titles.join(', '),
                    })
                  }
                >
                  <MapPin size={13} />
                  {locations[row.map].title}
                  {k.points.length > 1 ? ' · ' + (i + 1) : ''}
                </button>
              ))}
            </div>
          </div>
        ))}
        {row.titles.map((t) => (
          <small key={t}>{t}</small>
        ))}
      </div>
    </div>
  )
}
export function SupplyView({ quests, tab, marks, save, location, locate, raid, home }) {
  const [query, search] = useState('')
  const [missing, setMissing] = useState(false)
  const [map, change] = useState(!raid && (home || tab === 'items') ? 'all' : location.id)
  const collection = tab === 'kappa'
  const { items, keys } = useMemo(() => supplies(quests, collection), [quests, collection])
  const isKey = tab === 'keys'
  const rows = isKey ? keys : items
  const list = rows.filter((row) => collection || map === 'all' || row.map === map)
  const filled = (row) => (isKey ? !!marks[row.id] : collected(row, marks) === row.count)
  const done = list.filter(filled).length
  const match = (str) => normal(str).includes(normal(query.trim()))
  const shown = list.filter(
    (row) =>
      (!missing || !filled(row)) &&
      match(
        isKey
          ? [...row.locks.map((l) => l.title), ...row.titles, locations[row.map].title].join(' ')
          : [row.title, ...(row.options || []), ...row.parts.map((p) => p.quest)].join(' '),
      ),
  )
  return (
    <>
      {!collection && (
        <label className="kitMap">
          {isKey ? 'Локация' : 'Взять в рейд'}
          <select value={map} onChange={(e) => change(e.target.value)}>
            <option value="all">Все локации</option>
            {Object.values(locations).map((l) => (
              <option key={l.id} value={l.id}>
                {l.title} · {rows.filter((k) => k.map === l.id).length}
              </option>
            ))}
          </select>
        </label>
      )}
      <input
        placeholder={isKey ? 'Ключ или задание' : 'Предмет или задание'}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="kitInfo">
        <span>
          {isKey ? 'Взято' : 'Собрано'} · {done} / {list.length}
        </span>
        <button aria-pressed={missing} onClick={() => setMissing(!missing)}>
          {missing && <Check size={13} />}Осталось
        </button>
      </div>
      <div className="questRows kitRows">
        {!shown.length && (
          <p>
            {query
              ? 'Ничего не найдено'
              : list.length
                ? 'Все позиции отмечены'
                : isKey
                  ? 'Для активных заданий здесь нет известных ключей.'
                  : 'Для этих заданий ничего брать в рейд не нужно.'}
          </p>
        )}
        {shown.map((row) =>
          isKey ? (
            <KeyGroup
              key={row.id}
              {...{ row, marks, save, locate }}
              locked={!!raid && row.map !== raid.Map}
            />
          ) : (
            <Item key={row.id} {...{ row, marks, save }} />
          ),
        )}
      </div>
      <p>
        {collection
          ? 'Список «Коллекционера» доступен заранее.'
          : isKey
            ? 'Кнопка с локацией покажет замок.'
            : 'Только для закладки, маркировки и использования в рейде.'}{' '}
        Отметки ставятся вручную.
      </p>
    </>
  )
}
