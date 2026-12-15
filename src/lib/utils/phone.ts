/**
 * Маска российского телефона: «+7 (XXX) XXX-XX-XX» (15.12.2026).
 * Берёт из ввода только цифры; первая 8 или 7 считается кодом страны и заменяется на +7.
 * Работает по мере набора: «9» → «+7 (9», «9165» → «+7 (916) 5» и т. д.
 * Скобка закрывается только после четвёртой цифры, чтобы Backspace не «застревал».
 */
export function formatRuPhone(value: string): string {
  let digits = value.replace(/\D/g, '')
  if (!digits) {
    return ''
  }
  if (digits[0] === '8' || digits[0] === '7') {
    digits = digits.slice(1)
  }
  const d = digits.slice(0, 10)
  if (!d) {
    return ''
  }
  let out = `+7 (${d.slice(0, 3)}`
  if (d.length > 3) out += `) ${d.slice(3, 6)}`
  if (d.length > 6) out += `-${d.slice(6, 8)}`
  if (d.length > 8) out += `-${d.slice(8, 10)}`
  return out
}

/** Плейсхолдер для полей телефона. */
export const RU_PHONE_PLACEHOLDER = '+7 (___) ___-__-__'
