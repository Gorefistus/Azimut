import { lines, parse } from "./parse.mjs";

export function classify(frame) {
  const main = frame.full || frame.hud;
  let result = parse(main, frame.panel);
  if (frame.full && result.type === "unknown") {
    result = parse(frame.header, frame.panel);
  }
  if (result.type === "unknown" || result.type === "panel-needed") return null;
  if (
    result.type === "summary" &&
    !result.outcome &&
    !result.time &&
    result.xp == null
  )
    return null;
  const raw = [...lines(frame.header), ...lines(main)];
  if (frame.panel) raw.push(...lines(frame.panel));
  return { result, raw };
}

// During a fade-out partial rows can briefly replace an otherwise clean reading.
function quality(r) {
  switch (r.type) {
    case "exits":
      return (
        r.exits.filter((e) => e.title).length * 100 +
        r.exits.length * 3 +
        r.transits.length
      );
    case "kills":
      return r.recognized ? 1 + r.entries.length : 0;
    case "summary":
      return (
        Number(Boolean(r.outcome)) * 3 +
        Number(r.time != null) +
        Number(r.xp != null)
      );
    case "statistics":
      return (
        Number(r.standing != null) +
        Number(r.leastDamaged != null) +
        Number(r.ammoUsed != null) +
        Number(r.bodyPartsLost != null) +
        Object.keys(r.combat ?? {}).length
      );
    default:
      return 0;
  }
}

export function accept(previous, next, now) {
  if (!previous || now - previous.time > 8000) return true;
  return quality(next.result) >= quality(previous.result);
}
