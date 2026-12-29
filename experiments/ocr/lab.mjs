import icon from "../../public/azimut.svg";
import { lines } from "./parse.mjs";
import { classify, accept } from "./live.mjs";
const $ = (s) => document.querySelector(s);
const api = window.go.main.Lab;
$("#icon").src = icon;
const label = (s) => ($("#title").textContent = s);
function row(left, right) {
  const el = document.createElement("div");
  el.className = "line";
  const a = document.createElement("span"),
    b = document.createElement("strong");
  a.textContent = left;
  b.textContent = right ?? "Не прочитано";
  el.append(a, b);
  $("#output").append(el);
}
function render(result) {
  switch (result.type) {
    case "exits":
      label("Выходы");
      row(
        "Совпало со справочником",
        result.exits.filter((e) => e.title && !e.inferred).length +
          " / " +
          result.exits.length,
      );
      for (const e of result.exits)
        row(
          e.text || "Без названия",
          e.inferred ? "Вероятно, " + e.title : (e.title ?? "Нет совпадения"),
        );
      for (const t of result.transits) row("Переход", t);
      break;
    case "summary":
      label("Итог рейда");
      row(
        "Статус",
        {
          Killed: "Погиб",
          Survived: "Выжил",
          Runner: "Пробежка",
          MissingInAction: "Пропал без вести",
          Left: "Покинул рейд",
        }[result.outcome],
      );
      row("Опыт", result.xp);
      row("Время рейда", result.time);
      break;
    case "statistics":
      label("Статистика");
      for (const [key, name] of Object.entries({
        pmc: "Убито ЧВК",
        scav: "Убито Диких",
        headshots: "Убийств в голову",
        hits: "Попаданий",
        fatalHits: "Смертельных попаданий",
      })) {
        if (result.combat?.[key] != null) row(name, result.combat[key]);
      }
      if (result.standing != null)
        row("Изменение репутации", result.standing.toLocaleString("ru-RU"));
      if (result.leastDamaged) row("Наименьший урон", result.leastDamaged);
      if (result.bodyPartsLost != null)
        row("Частей тела потеряно", result.bodyPartsLost);
      if (result.ammoUsed != null)
        row("Боеприпасов израсходовано", result.ammoUsed);
      if (!$("#output").childElementCount) row("Данные", null);
      break;
    case "kills":
      label(
        result.recognized && !result.entries.length
          ? "Убийств нет"
          : result.incomplete
            ? "Убийства · неполный список"
            : "Список убийств",
      );
      row("ЧВК", result.recognized?.pmc);
      row("Дикие", result.recognized?.scav);
      row("Боссы", result.recognized?.boss);
      for (const e of result.entries)
        row("№ " + e.number + " · " + e.faction, e.weapon);
      break;
    default:
      label("Экран не распознан");
  }
}
let generation = 0,
  running = false,
  count = 0;
const status = (text) => ($("#status").textContent = text);
const recent = new Map();
function show(entry) {
  $("#detected").textContent = "Распознано · " + entry.stamp;
  $("#output").replaceChildren();
  render(entry.result);
  $("#matched").hidden = false;
  $("#recognized").textContent = entry.raw.join("\n");
}
function clear() {
  recent.clear();
  $("#history").replaceChildren();
  $("#matched").hidden = true;
  $("#recognized").textContent = "";
  $("#output").replaceChildren();
  $("#detected").textContent = "";
  $("#preview").hidden = true;
  $("#preview").removeAttribute("src");
  $("#empty").hidden = false;
  $("#liveRaw").hidden = true;
  $("#current").textContent = "";
  $("#name").textContent = "Только окно игры · Без сохранения кадров";
  label("Жду данные");
  count = 0;
}
async function start() {
  clear();
  const current = ++generation;
  running = true;
  $("#toggle").textContent = "Пауза";
  status("Подключение к EFT…");
  try {
    await api.Start($("#lang").value, current);
  } catch (e) {
    status(String(e));
    running = false;
    $("#toggle").textContent = "Повторить";
  }
}
window.runtime.EventsOn("ocr:frame", (id, json, ms) => {
  if (!running || id !== generation) return;
  const frame = JSON.parse(json);
  if (frame.state !== "live") {
    const note =
      {
        waiting: "Ожидание игры",
        minimized: "Игра свёрнута",
        "no-frame": "Ожидание нового кадра",
      }[frame.state] || frame.error;
    status(note);
    $("#empty").textContent = note;
    if (frame.state !== "no-frame") {
      $("#preview").hidden = true;
      $("#empty").hidden = false;
    }
    return;
  }
  const stamp = new Date().toLocaleTimeString("ru-RU");
  $("#preview").src = "data:image/jpeg;base64," + frame.image;
  $("#preview").hidden = false;
  $("#empty").hidden = true;
  $("#name").textContent =
    "EFT · " +
    frame.width +
    " × " +
    frame.height +
    " · Кадр " +
    ++count +
    " · " +
    stamp +
    " · " +
    ms +
    " мс";
  status("● Игра подключена");
  const entry = classify(frame);
  $("#liveRaw").hidden = false;
  $("#current").textContent =
    [...lines(frame.header), ...lines(frame.full || frame.hud)].join("\n") ||
    "Текст не найден";
  if (!entry) return;
  const type = entry.result.type,
    time = Date.now();
  if (!accept(recent.get(type), entry, time)) return;
  if (!recent.has(type)) {
    const button = document.createElement("button");
    button.textContent = {
      exits: "Выходы",
      summary: "Итог",
      kills: "Убийства",
      statistics: "Статистика",
    }[type];
    button.onclick = () => show(recent.get(type));
    $("#history").append(button);
  }
  recent.set(type, { ...entry, time, stamp });
  show(recent.get(type));
});
$("#preview").onclick = () => {
  if ($("#preview").src) {
    $("dialog img").src = $("#preview").src;
    $("dialog").showModal();
  }
};
$("dialog").onclick = () => $("dialog").close();
$("#toggle").onclick = async () => {
  if (!running) return start();
  running = false;
  ++generation;
  await api.Pause();
  status("Захват приостановлен");
  $("#toggle").textContent = "Продолжить";
};
$("#lang").onchange = () => {
  if (running) start();
};
api.Language().then((lang) => {
  $("#lang").value = lang;
  start();
});
