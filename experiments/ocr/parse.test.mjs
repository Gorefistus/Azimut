import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "./parse.mjs";
import { accept, classify } from "./live.mjs";

const screen = (...rows) => ({
  width: 1000,
  height: 400,
  words: rows.map((text, i) => ({ text, x: 0, y: 20 * i, w: 300, h: 12 })),
});

test("reconstructs columns, rejects ambiguous names and separates transit", () => {
  const full = screen(
    "noise EXFILØI",
    "EXFILØ2 Gate",
    "TRANSIT01 Transit to Woods",
  );
  full.words.unshift({ text: "Gate 3", x: 350, y: 3, w: 60, h: 10 });
  assert.deepEqual(parse(full), {
    type: "exits",
    exits: [
      { text: "Gate 3", title: "Ворота 3" },
      { text: "Gate", title: null },
    ],
    transits: ["Transit to Woods"],
  });
});

test("handles Cyrillic labels in a HUD crop", () => {
  const { exits } = parse(
    screen(),
    screen("ВЫХОД 01 Подвалы", "ВЫХОД02 Ворота 0 ???"),
  );
  assert.deepEqual(
    exits.map((e) => e.title),
    ["Подвалы", "Ворота 0"],
  );
});

test("recognizes Factory gate digits and resists fading exits", () => {
  const header = screen();
  const clean = classify({
    header,
    hud: screen(
      "ВЫХОД01 Подвалы",
      "ВЫХОД02 Ворота З",
      "ВЫХОД0З Ворота у медицинской палатки",
      "ВЫХОД04 Ворота во дворе",
      "ПЕРЕХОД01 Переход на Лес",
    ),
  });
  assert.deepEqual(
    clean.result.exits.map((e) => e.title),
    ["Подвалы", "Ворота 3", "Ворота у медицинской палатки", "Ворота во дворе"],
  );
  const partial = classify({ header, hud: screen("ВЫХОД02 ворота З") });
  assert.equal(accept({ ...clean, time: 1000 }, partial, 1600), false);
  assert.equal(accept({ ...clean, time: 1000 }, partial, 30000), true);
  assert.equal(classify({ header, hud: screen() }), null);
});

test("reads the current Russian raid end heading, skips empty transition frames", () => {
  const header = screen("РЕЙД ОКОНЧЕН");
  assert.equal(
    classify({ header, full: screen(), panel: screen("Убит в бою") }).result
      .outcome,
    "Killed",
  );
  assert.equal(classify({ header, full: screen(), panel: screen() }), null);
});

test("reads run-through badges with split glyphs, OCR errors and timers", () => {
  for (const label of [
    "Пробежка",
    "ПРО БЕЖКА 00:03:17",
    "ПPО6ЕЖKA",
    "Пробежа",
    "Пробежна",
    "Пробежал",
    "Run-through",
    "Run Through",
    "RunThrough",
  ]) {
    const frame = {
      header: screen("РЕИД ОКОНЧЕН"),
      full: screen(),
      panel: screen(label),
    };
    assert.equal(classify(frame)?.result.outcome, "Runner", label);
  }
});

test("uses the central full scan when the badge disappears from the panel", () => {
  const full = screen();
  full.words.push({ text: "Пробежка", x: 420, y: 210, w: 160, h: 18 });
  const frame = { header: screen(), full, panel: screen() };
  assert.equal(classify(frame), null);
  assert.equal(classify({ ...frame, results: true }).result.outcome, "Runner");
  assert.equal(
    classify({ ...frame, header: screen("РЕЙД ОКОНЧЕН") }).result.outcome,
    "Runner",
  );
  full.words[0].x = 0;
  assert.equal(classify({ ...frame, results: true }), null);
});

test("a missed heading needs a post-raid signal and an actual status badge", () => {
  const frame = { header: screen(), full: screen(), panel: screen("Пробежка") };
  assert.equal(classify(frame), null);
  const results = { ...frame, results: true };
  assert.equal(classify(results).result.outcome, "Runner");
  for (const text of [
    "Это пробежка",
    "Avoid a Run Through",
    "00:03:17",
    "Проверка",
  ]) {
    assert.equal(classify({ ...results, panel: screen(text) }), null);
  }
  assert.equal(
    classify({ ...results, full: screen("Убито диких 1") }).result.type,
    "statistics",
  );
  assert.equal(
    classify({ ...results, full: screen("ФРАКЦИЯ СТАТУС") }).result.type,
    "kills",
  );
});

test("Russian Factory HUD with merged slot numbers keeps transfers separate", () => {
  const data = parse(
    screen(
      "Найдите зону выхода",
      "выхода1 подвалы",
      "ВЫХОД@2 Ворота З",
      "ВЫХОД@З Ворота а",
      "ВЫХОДИ Ворота у медицинской палатки",
      "ВЫХОДЕ Ворота во дворе",
      "ПЕРЕХОДИ Переход на Лес",
      "ПЕРЕХОДЕ Переход на Таможню",
      "ПЕРЕХОДЕ Переход на Лабораторию",
    ),
  );
  assert.deepEqual(
    data.exits.map((e) => e.title),
    [
      "Подвалы",
      "Ворота 3",
      "Ворота 0",
      "Ворота у медицинской палатки",
      "Ворота во дворе",
    ],
  );
  assert.equal(data.exits[2].inferred, true);
  assert.equal(data.transits.length, 3);
  assert.equal(parse(screen("При выходе из игры")).type, "unknown");
  assert.equal(parse(screen("ВЫХОД03 Ворота а")).exits[0].title, null);
});

test("explicit no-kills message differs from a missing table", () => {
  const result = parse(
    screen("РЕЙД ОКОНЧЕН", "лопция ВРЕМЯ игрок ФРАКЦИЯ СТАТУС", "УБИЙСТВ НЕТ"),
  );
  assert.deepEqual(result.recognized, { pmc: 0, scav: 0, boss: 0 });
  assert.equal(result.incomplete, false);
  assert.equal(
    parse(screen("РЕЙД ОКОНЧЕН", "ФРАКЦИЯ СТАТУС")).recognized,
    null,
  );
});

test("Factory statistics survive a damaged heading", () => {
  const result = parse(
    screen(
      "ОКОНЧЕН",
      "А ИСТИКА РЕЙДА",
      "ЗАВОД",
      "Частей тела потеряно 1",
      "Наименее поражаемая часть тела ГОЛОВА",
      "Боеприпасов израсходовано 1",
    ),
  );
  assert.deepEqual(result, {
    type: "statistics",
    standing: null,
    leastDamaged: "ГОЛОВА",
    ammoUsed: 1,
    bodyPartsLost: 1,
  });
});

test("uses Russian combat counters without guessing unseen PMC count or ammo", () => {
  const record = classify({
    header: screen("ОКОНЧЕН"),
    full: screen(
      "А ИСТИКА РЕЙДА",
      "Убито диких 1",
      "Убийств в голову 1",
      "Количество попаданий 1",
      "Смертельных попаданий 1",
      "Боеприпасов израсходовано",
    ),
  });
  assert.deepEqual(record.result.combat, {
    scav: 1,
    headshots: 1,
    hits: 1,
    fatalHits: 1,
  });
  assert.equal(record.result.ammoUsed, null);
  const kills = parse(
    screen("ОКОНЧЕН", "1 Завод 00:01:02 Пример Дикий В голову (МРХ, 19.5 м)"),
  );
  assert.equal(kills.recognized.scav, 1);
});

test("keeps transit labels without red indices separate from numbered exits", () => {
  const result = parse(
    screen(
      "ВЫХОДО1 Подвалы",
      "ВЫХОД@З Ворота т",
      "Переход на Лес",
      "Переход на Таможню 0:00:56",
      "Переход на Лабораторию",
    ),
  );
  assert.equal(result.exits.length, 2);
  assert.equal(result.exits[1].inferred, true);
  assert.deepEqual(result.transits, [
    "Переход на Лес",
    "Переход на Таможню",
    "Переход на Лабораторию",
  ]);
});

test("counts distinct numbered rows only and keeps bosses separate", () => {
  const report = parse(
    screen(
      "RAID ENDED",
      "YOUR KILL LIST",
      "I A BOSS Headshot (AK, 10m)",
      "2 B BEAR Killed (M4, 5m)",
      "3 C USEC Killed",
      "4 D SCAV Killed",
      "4 D SCAV Killed",
    ),
  );
  assert.deepEqual(report.recognized, { pmc: 2, scav: 1, boss: 1 });
  assert.equal(report.entries[0].weapon, "AK");
  assert.equal(report.incomplete, false);
});

test("flags partial tables, rejects empty totals and clipped weapon text", () => {
  const report = parse(
    screen("72 Name SCAV Killed (MP,", "74 Name SCAV Killed"),
  );
  assert.equal(report.incomplete, true);
  assert.equal(report.entries[0].weapon, null);
  assert.equal(parse(screen("YOUR KILL LIST")).recognized, null);
});

test("only reads outcome and XP inside an end screen", () => {
  const panel = screen("Killed in Action", "00:17:30");
  panel.words.push({ text: "335", x: 498, y: 260, w: 40, h: 22 });
  assert.deepEqual(parse(screen("RAID ENDED"), panel), {
    type: "summary",
    outcome: "Killed",
    time: "00:17:30",
    xp: 335,
  });
  assert.equal(parse(screen(), panel).type, "unknown");
  assert.equal(
    parse(screen("Рейд завершён"), screen("Выжил")).outcome,
    "Survived",
  );
  assert.equal(parse(screen("RAID ENDED"), screen()).xp, null);
});

test("extracts labeled statistics and keeps missing values unknown", () => {
  assert.deepEqual(
    parse(
      screen(
        "RAID ENDED",
        "Overall standing change ø.øl",
        "Least damaged area HEAD",
      ),
    ),
    {
      type: "statistics",
      standing: 0.01,
      leastDamaged: "HEAD",
      ammoUsed: null,
      bodyPartsLost: null,
    },
  );
  assert.equal(parse(screen("Статистика рейда")).standing, null);
});
