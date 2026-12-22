/** Сокращения, которые в должности остаются заглавными: «Директор ООО». */
const ABBREVIATIONS = new Set([
  'ООО', 'АО', 'ПАО', 'ОАО', 'ЗАО', 'ИП', 'НКО', 'АНО', 'ФГУП', 'ГУП', 'МУП', 'ФГБУ', 'ФГБОУ', 'ФГАУ', 'ФГАОУ',
  'ФГКУ', 'ГБУ', 'ГБУЗ', 'ГАУЗ', 'ГУЗ', 'ОГБУЗ', 'КГБУЗ', 'МБУЗ', 'НИИ', 'РФ',
])

/**
 * Должность: первая буква большая, остальные маленькие.
 * «ГЕНЕРАЛЬНЫЙ ДИРЕКТОР» → «Генеральный директор». Если в строке уже есть маленькие буквы,
 * меняется только первая, чтобы не испортить написанное вручную.
 */
export function formatJobTitle(value: string): string {
  const text = value.trim()
  const lowered = /\p{Ll}/u.test(text)
    ? text
    : text.replace(/\p{L}+/gu, (word) => (ABBREVIATIONS.has(word) ? word : word.toLowerCase()))
  return lowered.replace(/\p{L}/u, (letter) => letter.toUpperCase())
}
