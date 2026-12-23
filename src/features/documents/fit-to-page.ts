/**
 * Документ чуть больше листа А4 уменьшаем так, чтобы он поместился на один лист.
 * Сильнее 75 % не сжимаем: текст станет мелким. Такой документ печатается на нескольких листах.
 */
export const MIN_FIT_ZOOM = 0.75

/** Запас: измерение на экране и печать немного отличаются. */
export const FIT_SAFETY = 0.985

/** Самый крупный масштаб, при котором документ помещается на лист; 1 — менять не нужно или нельзя. */
export function pickFitZoom(fits: (zoom: number) => boolean) {
  if (fits(1) || !fits(MIN_FIT_ZOOM)) {
    return 1
  }
  let zoom = 0.99
  while (zoom > MIN_FIT_ZOOM && !fits(zoom)) {
    zoom = Math.round((zoom - 0.01) * 100) / 100
  }
  return zoom
}
