import names from "../../src/map-en.json" with { type: "json" };

const key = (s) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\d]/gu, "");
const exits = new Map();
for (const [ru, en] of Object.entries(names.exit)) {
  for (const alias of [ru, en]) {
    const k = key(alias);
    // An English alias can have several map-specific entries. Never guess a marker.
    if (!exits.has(k)) exits.set(k, new Set());
    exits.get(k).add(ru);
  }
}

// Windows OCR often returns the table one column at a time.
export function lines({ words }) {
  const groups = [];
  const center = (w) => w.y + w.h / 2;
  for (const word of [...words].sort((a, b) => center(a) - center(b))) {
    const group = groups.at(-1);
    if (
      group &&
      center(word) - center(group[0]) < Math.max(word.h, group[0].h) * 0.55
    )
      group.push(word);
    else groups.push([word]);
  }
  return groups.map((row) =>
    row
      .sort((a, b) => a.x - b.x)
      .map((w) => w.text)
      .join(" "),
  );
}

const digits = (s) => s.replace(/[øØOoОо]/g, "0").replace(/[IlІ]/g, "1");
const slot =
  /(?:^|\s)(EXFIL|[ВB]Ы[ХX][ОO]Д|TRANSIT|ПЕРЕХОД)\s*(?:[ØОOоo\dIl@eЗз]{1,2}|а[\dз]|[ИЕ])(?:\s+(.*))?$/iu;
function extraction(rows) {
  const list = [],
    transits = [];
  for (const row of rows) {
    const match = row.match(slot);
    if (!match) {
      // The red transit index can disappear against a dark background.
      if (/^(?:переход на|transit to)\s+\S/iu.test(row))
        transits.push(row.replace(/\s+\d+:\d+(?::\d+)?$/u, ""));
      continue;
    }
    const text = (match[2] ?? "")
      .replace(/\s+(?:\?+|\d+:\d+(?::\d+)?)$/, "")
      .trim();
    // The slot digits can merge into one Cyrillic glyph. Only accept that
    // case for recognizable labels, not prose like "при выходе из игры".
    const merged = /(?:выход|переход)[ие]\s/iu.test(row);
    if (/^(transit|переход)/i.test(match[1])) {
      if (merged && !/^переход\s/iu.test(text)) continue;
      transits.push(text);
      continue;
    }
    // Confine substitutions to gate numbers. A low contrast slashed zero
    // sometimes reads as а. Mark this inference separately in the UI.
    const inferred =
      /^ворота\s+[ат]$/iu.test(text) &&
      rows.some((r) => /подвалы|медицинской палатки|ворота во дворе/iu.test(r));
    const normalized = inferred
      ? "Ворота 0"
      : text
          .replace(/^(ворота|gate)\s*[Зз]$/iu, "$1 3")
          .replace(/^(ворота|gate)\s*[ОоOoØ]$/iu, "$1 0");
    const aliases = exits.get(key(normalized));
    if (merged && !aliases) continue;
    list.push({
      text,
      title: aliases?.size === 1 ? [...aliases][0] : null,
      ...(inferred ? { inferred: true } : {}),
    });
  }
  if (list.length) return { type: "exits", exits: list, transits };
}

const factions = {
  USEC: "USEC",
  BEAR: "BEAR",
  SCAV: "SCAV",
  BOSS: "BOSS",
  ДИКИЙ: "SCAV",
  БОСС: "BOSS",
};
function kills(rows) {
  const counters = { pmc: 0, scav: 0, boss: 0 };
  const entries = [];
  for (const row of rows) {
    const m = row.match(
      /^\s*([\dIØl]+)\s+.*?\s+(USEC|BEAR|SCAV|BOSS|Дикий|Босс)\s+(.+)$/iu,
    );
    if (!m) continue;
    const faction = factions[m[2].toUpperCase()];
    const number = Number(digits(m[1]));
    if (!number || entries.some((e) => e.number === number)) continue;
    const weapon = m[3].match(/\(([^,()]+),[^()]+\)/)?.[1] ?? null;
    entries.push({ number, faction, weapon });
    counters[
      faction === "USEC" || faction === "BEAR" ? "pmc" : faction.toLowerCase()
    ]++;
  }
  if (
    !entries.length &&
    rows.some((s) => /^(?:убийств нет|нет убийств|no kills)[.!]?$/iu.test(s))
  ) {
    return { type: "kills", entries, recognized: counters, incomplete: false };
  }
  return {
    type: "kills",
    entries,
    recognized: entries.length ? counters : null,
    incomplete: !entries.length || entries.some((e, i) => e.number !== i + 1),
  };
}

const outcomes = [
  [
    /killed in action|убит в бою|погиб в бою|^(?:убит|погиб)(?:\s|$)/i,
    "Killed",
  ],
  [/^(?:survived|выжил)(?:\s|$)/i, "Survived"],
  [/missing in action|пропал без вести/i, "MissingInAction"],
  [/left the action|покинул рейд/i, "Left"],
];

// The badge and timer often share a row. Match a label, never a sentence
// mentioning run-through penalties or the name of a player in the kill list.
function runnerBadge(row) {
  const label = key(
    row
      .replace(/(?:время рейда|rai[do] time)/giu, "")
      .replace(
        /[\dОоOoØIl]{1,2}[:.][\dОоOoØIl]{2}(?:[:.][\dОоOoØIl]{2})?/gu,
        "",
      ),
  );
  if (/^runthr[o0]ugh$/.test(label)) return true;
  const ru = label
    .replaceAll("p", "р")
    .replace(/[0o]/g, "о")
    .replaceAll("6", "б")
    .replaceAll("e", "е")
    .replaceAll("k", "к")
    .replaceAll("a", "а");
  if (ru === "пробежал") return true;
  // Allow one dropped or misread glyph on the coloured Russian badge.
  const badge = "пробежка";
  if (ru.length !== badge.length && ru.length !== badge.length - 1)
    return false;
  let i = 0;
  while (i < ru.length && ru[i] === badge[i]) i++;
  return (
    ru.slice(i + (ru.length === badge.length ? 1 : 0)) === badge.slice(i + 1)
  );
}

function hasRunnerBadge(rows, full) {
  if (rows.some(runnerBadge)) return true;
  // The full scan uses different contrast and scale. Restrict its fallback
  // to the centre so surrounding text cannot become an outcome.
  const words = full.words.filter((w) => {
    const x = (w.x + w.w / 2) / full.width;
    const y = (w.y + w.h / 2) / full.height;
    return x > 0.25 && x < 0.75 && y > 0.35 && y < 0.82;
  });
  return lines({ words }).some(runnerBadge);
}

function summary(panel, full) {
  const rows = lines(panel);
  const outcome =
    outcomes.find(([pattern]) => rows.some((s) => pattern.test(s)))?.[1] ??
    (hasRunnerBadge(rows, full) ? "Runner" : null);
  const time =
    rows
      .map(digits)
      .join(" ")
      .match(/\b\d{2}:[0-5]\d:[0-5]\d\b/)?.[0] ?? null;
  // Only accept a single number in the central XP area below the status badge.
  const numbers = panel.words.filter(
    (w) =>
      w.y > panel.height * 0.55 &&
      w.y < panel.height * 0.9 &&
      Math.abs((w.x + w.w / 2) / panel.width - 0.5) < 0.15 &&
      /^\d+$/.test(w.text),
  );
  const xp = numbers.length === 1 ? Number(numbers[0].text) : null;
  return { type: "summary", outcome, time, xp };
}

function stats(rows) {
  const change = rows.find((s) =>
    /overall standing change|общее изменение репутации/i.test(s),
  );
  const standing =
    change && digits(change).match(/\s([+-]?\d+[.,]\d{2})$/)?.[1];
  const least = rows.find((s) =>
    /least damaged area|наименее (?:поврежд[её]нная|поражаемая)/i.test(s),
  );
  const area =
    least?.match(
      /(head|thorax|stomach|(?:left|right) (?:arm|leg)|голова|грудь|живот)$/i,
    )?.[1] ?? null;
  function counter(label) {
    const row = rows.find((s) => label.test(s));
    const value = row?.match(/\s([0-9ØøОо@Il]{1,5})$/u)?.[1];
    return value == null ? null : Number(digits(value.replaceAll("@", "0")));
  }
  const combat = {};
  for (const [field, label] of [
    ["scav", /убито диких|scavs killed/iu],
    ["pmc", /убито чвк|pmcs killed/iu],
    ["headshots", /убийств в голову|headshots/iu],
    ["hits", /количество попаданий|hit count/iu],
    ["fatalHits", /смертельных попаданий|fatal hits/iu],
  ]) {
    const value = counter(label);
    if (value != null) combat[field] = value;
  }
  return {
    type: "statistics",
    ...(Object.keys(combat).length ? { combat } : {}),
    ammoUsed: counter(/боеприпасов израсходовано|ammo used/iu),
    bodyPartsLost: counter(/частей тела потеряно|body parts lost/iu),
    standing: standing ? Number(standing.replace(",", ".")) : null,
    leastDamaged: area,
  };
}

export function parse(full, region = null, { results, header } = {}) {
  const rows = lines(full);
  const text = (header ? [...lines(header), ...rows] : rows).join("\n");
  const numberedRows = rows.filter((s) =>
    /^\d+\s+.+\s+(?:SCAV|USEC|BEAR|BOSS|Дикий|Босс)\s+\S+/iu.test(s),
  );
  if (
    numberedRows.length >= 2 ||
    (numberedRows.length === 1 &&
      /окончен|raid ended|фракция|faction/iu.test(text)) ||
    /убийств нет|нет убийств|no kills|фракция\s+статус|your kill list|список (?:ваших )?(?:убийств|убитых)|ваши убийства|player .*faction .*status/i.test(
      text,
    )
  )
    return kills(rows);
  if (
    /raid statistics|статистика рейда|overall standing change|least damaged area|наименее поражаемая часть тела|частей тела потеряно|боеприпасов израсходовано|убито диких|убито чвк|убийств в голову|ammo used|body parts lost/iu.test(
      text,
    )
  )
    return stats(rows);
  if (
    /early termination|raid ended|rai[do] time|ре[йи]д (?:заверш[её]н|окончен)|завершение рейда|время рейда|дос.*завершение/i.test(
      text,
    )
  ) {
    return region ? summary(region, full) : { type: "panel-needed" };
  }
  if (results && region) {
    const report = summary(region, full);
    if (report.outcome) return report;
  }
  return (
    extraction(rows) ??
    (region && extraction(lines(region))) ?? { type: "unknown" }
  );
}
