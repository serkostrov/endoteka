import { TriangleAlert } from 'lucide-react'

import { findCyrillicLetters } from '../schemas'

/**
 * Предупреждение (не запрет): в серийном номере есть русские буквы.
 * Основной вариант — латиница; кириллицу сохранить можно, но обычно это ошибка раскладки.
 */
export function SerialCyrillicWarning({ value }: { value: string }) {
  const letters = findCyrillicLetters(value)
  if (letters.length === 0) {
    return null
  }
  return (
    <p className="mt-1 flex items-start gap-1.5 text-[12.5px] leading-snug font-medium text-destructive" role="status">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span>
        В серийном номере есть буквы не на английском языке ({letters.join(', ')}) — это нетипично для системы.
        Проверьте раскладку клавиатуры.
      </span>
    </p>
  )
}
