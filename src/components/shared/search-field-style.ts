/**
 * Единый вид полей поиска (вариант B «подсветка фоном», 15.12.2026).
 * Пусто — белое поле с обычной серой рамкой (как раньше); ввод — белое поле с тонкой голубой рамкой ВНУТРИ
 * (без свечения наружу, поэтому не упирается в соседние кнопки);
 * заполнено и курсор ушёл — светло-голубое поле с синим текстом («поиск применён»).
 * Для «заполнено» нужен атрибут placeholder у поля (работает через :placeholder-shown).
 */
export const searchFieldClass = [
  'rounded-[9px] border-input bg-card transition-colors placeholder:text-[#6C757D]',
  'focus-visible:border-[#9DBCE8] focus-visible:bg-card focus-visible:ring-0',
  'not-placeholder-shown:not-focus:border-[#BCD3F0] not-placeholder-shown:not-focus:bg-[#E7F0FB]',
  'not-placeholder-shown:not-focus:font-medium not-placeholder-shown:not-focus:text-[#174EA6]',
  '[&::-webkit-search-cancel-button]:appearance-none',
].join(' ')

/** Цвет лупы: синяя, когда в поле что-то введено. */
export function searchIconClass(hasValue: boolean) {
  return hasValue ? 'text-[#174EA6]' : 'text-[#6C757D]'
}
