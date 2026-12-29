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
  /(?:^|\s)(EXFIL|[ВB]Ы[ХX][ОO]Д|TRANSIT|ПЕРЕХОД)\s*[ØОOоo\dIl@eЗз]{1,2}(?:\s+(.*))?$/iu;
function extraction(rows) {
  const list = [],
    transits = [];
  for (const row of rows) {
    const match = row.match(slot);
    if (!match) continue;
    const text = (match[2] ?? "")
      .replace(/\s+(?:\?+|\d+:\d+(?::\d+)?)$/, "")
      .trim();
    if (/^(transit|переход)/i.test(match[1])) {
      transits.push(text);
      continue;
    }
    // The Russian OCR model reads the stencilled 3 as Cyrillic З.
    // Only correct it in the numeric suffix of a gate label.
    const normalized = text
      .replace(/^(ворота|gate)\s*[Зз]$/iu, "$1 3")
      .replace(/^(ворота|gate)\s*[ОоOoØ]$/iu, "$1 0");
    const aliases = exits.get(key(normalized));
    list.push({ text, title: aliases?.size === 1 ? [...aliases][0] : null });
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
  [/run through|пробежка/i, "Runner"],
  [/missing in action|пропал без вести/i, "MissingInAction"],
  [/left the action|покинул рейд/i, "Left"],
];

function summary(panel) {
  const rows = lines(panel);
  const outcome =
    outcomes.find(([pattern]) => rows.some((s) => pattern.test(s)))?.[1] ??
    null;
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
    /least damaged area|наименее поврежд[её]нная/i.test(s),
  );
  const area =
    least?.match(
      /(head|thorax|stomach|(?:left|right) (?:arm|leg)|голова|грудь|живот)$/i,
    )?.[1] ?? null;
  return {
    type: "statistics",
    standing: standing ? Number(standing.replace(",", ".")) : null,
    leastDamaged: area,
  };
}

export function parse(full, region = null) {
  const rows = lines(full);
  const text = rows.join("\n");
  const numberedRows = rows.filter((s) =>
    /^\d+\s+.+\s+(?:SCAV|USEC|BEAR|BOSS|Дикий|Босс)\s+\S+/iu.test(s),
  );
  if (
    numberedRows.length >= 2 ||
    /your kill list|список (?:ваших )?(?:убийств|убитых)|ваши убийства|player .*faction .*status/i.test(
      text,
    )
  )
    return kills(rows);
  if (
    /raid statistics|статистика рейда|overall standing change|least damaged area/i.test(
      text,
    )
  )
    return stats(rows);
  if (
    /early termination|raid ended|rai[do] time|рейд (?:заверш[её]н|окончен)|завершение рейда|время рейда/i.test(
      text,
    )
  ) {
    return region ? summary(region) : { type: "panel-needed" };
  }
  return (
    extraction(rows) ??
    (region && extraction(lines(region))) ?? { type: "unknown" }
  );
}
