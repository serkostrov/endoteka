const QUOTES = new Set(['"', '“', '”', '„', '‟'])

/**
 * Парные кавычки → «ёлочки»: ООО "Ромашка" → ООО «Ромашка».
 * Без пары (одиночная кавычка, дюймы 5") строка не меняется.
 * То же правило стоит в базе (normalize_quotes), здесь — чтобы было видно сразу в форме.
 */
export function normalizeQuotes(value: string): string {
  let result = ''
  let previous = ''
  let depth = 0
  let found = false

  for (const char of value) {
    let next = char
    if (QUOTES.has(char)) {
      found = true
      let opening = previous === '' || /[\s([/«—–-]/.test(previous)
      if (!opening && depth === 0) {
        if (/[0-9]/.test(previous)) {
          return value
        }
        opening = true
      }
      next = opening ? '«' : '»'
    }
    if (next === '«') {
      depth += 1
    } else if (next === '»') {
      depth -= 1
      if (depth < 0) {
        return value
      }
    }
    result += next
    previous = next
  }

  return found && depth === 0 ? result : value
}
