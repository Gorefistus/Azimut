import { t, locale } from './i18n.mjs'
export function routeLength(points) {
  let length = 0
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].X - points[i - 1].X, points[i].Z - points[i - 1].Z)
  }
  return length
}
export function raidStats(run) {
  const points = run.Points || []
  const seconds =
    !run.EstimatedEnd && run.End > run.Start && run.End - run.Start < 10800000
      ? Math.floor((run.End - run.Start) / 1000)
      : null
  return {
    duration:
      run.OCR?.time ||
      (seconds === null
        ? '—'
        : [Math.floor(seconds / 60), seconds % 60]
            .map((n) => String(n).padStart(2, '0'))
            .join(':')),
    distance:
      points.length < 2
        ? '—'
        : Math.round(routeLength(points)).toLocaleString(locale) + t(' м', ' m'),
    count: points.length,
  }
}
