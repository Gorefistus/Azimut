import icon from "../../public/azimut.svg";
import { lines, parse } from "./parse.mjs";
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
        result.exits.filter((e) => e.title).length +
          " / " +
          result.exits.length,
      );
      for (const e of result.exits)
        row(e.text || "Без названия", e.title ?? "Нет совпадения");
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
      row("Изменение репутации", result.standing?.toLocaleString("ru-RU"));
      row("Наименьший урон", result.leastDamaged);
      break;
    case "kills":
      label(
        result.incomplete ? "Убийства · неполный список" : "Список убийств",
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
async function scan(index) {
  const controls = document.querySelectorAll("button,select");
  controls.forEach((c) => (c.disabled = true));
  try {
    if (index !== undefined) {
      const image = await api.Open(index);
      if (!image) return;
      $("#preview").src = image.image;
      $("#name").textContent = image.name;
      $("#sample").value = String(index);
      if (index >= 0) $("#lang").value = "en-US";
    }
    if (!$("#preview").getAttribute("src")) return;
    $("details").hidden = true;
    $("#output").replaceChildren();
    label("Читаю скриншот…");
    const read = async (mode) =>
      JSON.parse(await api.Read($("#lang").value, mode));
    const full = await read("full");
    let result = parse(full);
    const raw = lines(full);
    if (result.type === "panel-needed" || result.type === "unknown") {
      const extra = await read(
        result.type === "panel-needed" ? "panel" : "hud",
      );
      raw.push("", "Фрагмент", ...lines(extra));
      result = parse(full, extra);
    }
    $("pre").textContent = raw.join("\n") || "Текст не найден";
    $("details").hidden = false;
    render(result);
  } catch (e) {
    label("Не удалось прочитать файл");
    $("details").hidden = true;
    $("#output").textContent = String(e);
  } finally {
    controls.forEach((c) => (c.disabled = false));
  }
}
$("#preview").onclick = () => {
  if ($("#preview").src) {
    $("dialog img").src = $("#preview").src;
    $("dialog").showModal();
  }
};
$("dialog").onclick = () => $("dialog").close();
$("#open").onclick = () => scan(-1);
$("#lang").onchange = () => scan();
$("#sample").onchange = (e) => scan(Number(e.target.value));
scan(0);
