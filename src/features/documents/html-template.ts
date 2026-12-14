import DOMPurify from 'dompurify'
import QRCode from 'qrcode'

import { isBarcodeType, renderLinearBarcode, type BarcodeType } from '@/lib/constants/barcode'
import { toIsoDate } from '@/lib/utils/date'

import { interpolateTemplate, isResolvablePlaceholderKey, resolvePlaceholderValue } from './interpolate'
import type { DocumentContext, PageMarginsMm, TemplateBlock } from './template-schema'
import { normalizePageMargins } from './template-schema'

const FIELD_PATTERN =
  /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+)(?:\|([^}]+))?\s*\}\}/g

export function templateHtml(blocks: TemplateBlock[]): string {
  const htmlBlock = blocks.find((block) => block.type === 'html')
  if (htmlBlock && htmlBlock.type === 'html' && htmlBlock.html.trim()) {
    return htmlBlock.html
  }
  return blocks.map(blockToHtml).join('')
}

export function htmlTemplateBody(
  html: string,
  id?: string,
  margins?: PageMarginsMm,
): TemplateBlock[] {
  return [
    {
      id: id ?? crypto.randomUUID(),
      type: 'html',
      html,
      margins: normalizePageMargins(margins),
    },
  ]
}

export function sanitizeDocumentHtml(html: string) {
  return unwrapNestedDocFieldsHtml(
    DOMPurify.sanitize(normalizeTableColumnWidths(html), {
      ALLOWED_TAGS: [
        'p',
        'br',
        'hr',
        'div',
        'span',
        'strong',
        'b',
        'em',
        'i',
        'u',
        's',
        'strike',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'table',
        'thead',
        'tbody',
        'tfoot',
        'colgroup',
        'col',
        'caption',
        'tr',
        'th',
        'td',
        'img',
        'ul',
        'ol',
        'li',
        'a',
        'blockquote',
        'sup',
        'sub',
        'font',
        'svg',
        'path',
        'text',
      ],
      ALLOWED_ATTR: [
        'class',
        'style',
        'src',
        'alt',
        'href',
        'target',
        'rel',
        'width',
        'height',
        'span',
        'colspan',
        'rowspan',
        'border',
        'cellpadding',
        'cellspacing',
        'data-code',
        'data-field',
        'data-date-format',
        'data-barcode-type',
        'viewBox',
        'preserveAspectRatio',
        'd',
        'stroke',
        'stroke-width',
        'fill',
        'x',
        'y',
        'text-anchor',
        'font-size',
        'role',
        'aria-label',
      ],
      ALLOW_DATA_ATTR: true,
    }),
  )
}

/**
 * TinyMCE хранит ширины колонок в <colgroup>/<col> (и иногда только в data-mce-style).
 * Перед печатью/превью поднимаем их в style, собираем colgroup и переводим абсолютные
 * ширины в % — иначе px/pt с холста редактора вылезают за поля листа.
 */
export function normalizeTableColumnWidths(html: string) {
  if (typeof DOMParser === 'undefined' || !html.includes('<table')) {
    return html
  }

  const parsed = new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
  const root = parsed.getElementById('root')
  if (!root) {
    return html
  }

  for (const el of root.querySelectorAll('col, td, th, table')) {
    promoteMceStyle(el)
  }

  for (const table of root.querySelectorAll('table')) {
    ensureColgroupFromCells(table)
    convertAbsoluteColumnWidthsToPercent(table)
    // Если есть colgroup — ширины только там; px на td снова раздувают таблицу в Chrome print.
    if (table.querySelector(':scope > colgroup, :scope > col')) {
      for (const cell of table.querySelectorAll('td, th')) {
        stripWidth(cell)
      }
    }
    clampTableToPageWidth(table)
  }

  for (const el of root.querySelectorAll('[style], [width], [height]')) {
    stripPrintOverflowHints(el)
  }

  return root.innerHTML
}

function promoteMceStyle(el: Element) {
  const mce = el.getAttribute('data-mce-style')?.trim()
  if (!mce) {
    return
  }
  const current = el.getAttribute('style')?.trim() || ''
  if (!current) {
    el.setAttribute('style', mce)
  } else if (!/\bwidth\s*:/i.test(current) && /\bwidth\s*:/i.test(mce)) {
    el.setAttribute('style', `${current.replace(/;?\s*$/, '')}; ${mce}`)
  }
  el.removeAttribute('data-mce-style')
}

function ensureColgroupFromCells(table: HTMLTableElement) {
  if (table.querySelector(':scope > colgroup, :scope > col')) {
    return
  }
  const firstRow = table.rows[0]
  if (!firstRow) {
    return
  }
  const widths = [...firstRow.cells].map((cell) => {
    const fromStyle = /(?:^|;)\s*width\s*:\s*([^;]+)/i.exec(cell.getAttribute('style') || '')?.[1]?.trim()
    return fromStyle || cell.getAttribute('width')?.trim() || ''
  })
  if (!widths.some(Boolean)) {
    return
  }

  const colgroup = table.ownerDocument.createElement('colgroup')
  for (const width of widths) {
    const col = table.ownerDocument.createElement('col')
    if (width) {
      col.setAttribute('style', `width: ${width}`)
    }
    colgroup.appendChild(col)
  }
  table.insertBefore(colgroup, table.firstChild)
}

function readWidthToken(el: Element): string {
  const fromStyle = /(?:^|;)\s*width\s*:\s*([^;]+)/i.exec(el.getAttribute('style') || '')?.[1]?.trim()
  if (fromStyle) {
    return fromStyle
  }
  return el.getAttribute('width')?.trim() || ''
}

function parseWidthToNumber(token: string): { value: number; unit: 'px' | 'pt' | 'mm' | '%' | 'other' } | null {
  const match = /^([\d.]+)\s*(px|pt|mm|%)?$/i.exec(token.trim())
  if (!match) {
    return null
  }
  const value = Number.parseFloat(match[1] ?? '')
  if (!Number.isFinite(value) || value <= 0) {
    return null
  }
  const unit = (match[2]?.toLowerCase() || 'px') as 'px' | 'pt' | 'mm' | '%'
  return { value, unit }
}

/** Абсолютные ширины колонок → доли %, чтобы таблица умещалась в ширину листа. */
function convertAbsoluteColumnWidthsToPercent(table: HTMLTableElement) {
  const cols = [...table.querySelectorAll(':scope > colgroup col, :scope > col')]
  const targets: Element[] =
    cols.length > 0
      ? cols
      : table.rows[0]
        ? [...table.rows[0].cells]
        : []
  if (targets.length === 0) {
    return
  }

  const parsed = targets.map((el) => parseWidthToNumber(readWidthToken(el)))
  const hasAbsolute = parsed.some((item) => item && item.unit !== '%')
  if (!hasAbsolute) {
    // Уже проценты — нормализуем сумму к 100%, если разъехалась.
    const percents = parsed.map((item) => (item && item.unit === '%' ? item.value : 0))
    const sum = percents.reduce((acc, value) => acc + value, 0)
    if (sum > 100.5 || (sum > 0 && sum < 99.5 && percents.every((value) => value > 0))) {
      applyPercentWidths(targets, percents)
    }
    return
  }

  const weights = parsed.map((item) => {
    if (!item) {
      return 0
    }
    if (item.unit === '%') {
      return item.value
    }
    if (item.unit === 'pt') {
      return item.value * (96 / 72)
    }
    if (item.unit === 'mm') {
      return item.value * (96 / 25.4)
    }
    return item.value
  })
  if (!weights.some((value) => value > 0)) {
    return
  }

  applyPercentWidths(targets, weights)

  // Ширины на ячейках первой строки больше не нужны — источник правды colgroup.
  if (cols.length > 0 && table.rows[0]) {
    for (const cell of table.rows[0].cells) {
      stripWidth(cell)
    }
  }
}

function applyPercentWidths(targets: Element[], weights: number[]) {
  const total = weights.reduce((acc, value) => acc + value, 0)
  if (total <= 0) {
    return
  }
  let assigned = 0
  targets.forEach((el, index) => {
    const isLast = index === targets.length - 1
    let pct = isLast
      ? Math.max(0, Math.round((100 - assigned) * 100) / 100)
      : Math.round(((weights[index] ?? 0) / total) * 10000) / 100
    if (!isLast) {
      assigned += pct
    }
    if (pct <= 0 && !isLast) {
      return
    }
    setWidthPercent(el, pct)
  })
}

function setWidthPercent(el: Element, pct: number) {
  const style = (el.getAttribute('style') || '')
    .replace(/(?:^|;)\s*width\s*:[^;]*/gi, '')
    .replace(/;;+/g, ';')
    .replace(/^;|;$/g, '')
    .trim()
  const next = style ? `${style}; width: ${pct}%` : `width: ${pct}%`
  el.setAttribute('style', next)
  el.removeAttribute('width')
}

function stripWidth(el: Element) {
  const style = (el.getAttribute('style') || '')
    .replace(/(?:^|;)\s*width\s*:[^;]*/gi, '')
    .replace(/;;+/g, ';')
    .replace(/^;|;$/g, '')
    .trim()
  if (style) {
    el.setAttribute('style', style)
  } else {
    el.removeAttribute('style')
  }
  el.removeAttribute('width')
}

function clampTableToPageWidth(table: HTMLTableElement) {
  let style = (table.getAttribute('style') || '')
    .replace(/(?:^|;)\s*width\s*:[^;]*/gi, '')
    .replace(/(?:^|;)\s*max-width\s*:[^;]*/gi, '')
    .replace(/(?:^|;)\s*min-width\s*:[^;]*/gi, '')
    .replace(/(?:^|;)\s*table-layout\s*:[^;]*/gi, '')
    .replace(/(?:^|;)\s*margin(?:-left|-right)?\s*:[^;]*/gi, '')
    .replace(/;;+/g, ';')
    .replace(/^;|;$/g, '')
    .trim()

  style = [
    style,
    'width: 100%',
    'max-width: 100%',
    'table-layout: fixed',
    'box-sizing: border-box',
    'margin-left: 0',
    'margin-right: 0',
  ]
    .filter(Boolean)
    .join('; ')

  table.setAttribute('style', style)
  table.removeAttribute('width')
}

/** Убирает CSS, из‑за которого Chrome в системном preview обрезает правый край. */
function stripPrintOverflowHints(el: Element) {
  if (el instanceof HTMLTableElement || el.tagName === 'COL' || el.tagName === 'COLGROUP') {
    return
  }

  let style = el.getAttribute('style') || ''
  if (!style && !el.hasAttribute('width')) {
    return
  }

  style = style
    .replace(/(?:^|;)\s*min-width\s*:[^;]*/gi, '')
    .replace(/(?:^|;)\s*white-space\s*:\s*nowrap\s*/gi, '')
    .replace(/;;+/g, ';')
    .replace(/^;|;$/g, '')
    .trim()

  const widthToken = /(?:^|;)\s*width\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim()
  const parsed = widthToken ? parseWidthToNumber(widthToken) : null
  if (parsed && parsed.unit !== '%') {
    const px =
      parsed.unit === 'pt'
        ? parsed.value * (96 / 72)
        : parsed.unit === 'mm'
          ? parsed.value * (96 / 25.4)
          : parsed.value
    // Широкие блоки с холста A4 — в % от листа; мелкие (логотип и т.п.) не трогаем.
    if (px >= 400 && el.tagName !== 'IMG' && el.tagName !== 'SVG') {
      style = style
        .replace(/(?:^|;)\s*width\s*:[^;]*/gi, '')
        .replace(/;;+/g, ';')
        .replace(/^;|;$/g, '')
        .trim()
      style = style ? `${style}; width: 100%; max-width: 100%` : 'width: 100%; max-width: 100%'
    }
  }

  if (style) {
    el.setAttribute('style', style)
  } else {
    el.removeAttribute('style')
  }

  if (el.tagName !== 'IMG' && el.tagName !== 'SVG') {
    const widthAttr = el.getAttribute('width')
    if (widthAttr && Number.parseFloat(widthAttr) >= 400) {
      el.removeAttribute('width')
    }
  }
}

export async function renderFilledDocumentHtml(html: string, context: DocumentContext) {
  const prepared = prepareDocumentHtml(html, context)
  const qrValues = collectDocumentQrValues(prepared)
  const qrMap = qrValues.length > 0 ? await buildQrMap(qrValues) : {}
  return sanitizeDocumentHtml(embedVisualCodes(prepared, qrMap))
}

export function collectAttrValues(html: string, selector: string) {
  if (typeof DOMParser === 'undefined') {
    return [] as string[]
  }
  const parsed = new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
  const root = parsed.getElementById('root')
  if (!root) {
    return []
  }
  return [
    ...new Set(
      [...root.querySelectorAll(selector)]
        .map((node) => node.getAttribute('data-code')?.trim() ?? '')
        .filter(Boolean),
    ),
  ]
}

/** QR из .doc-qr и из .doc-barcode с типом qr (вариация как на карточке). */
export function collectDocumentQrValues(html: string) {
  if (typeof DOMParser === 'undefined') {
    return [] as string[]
  }
  const parsed = new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
  const root = parsed.getElementById('root')
  if (!root) {
    return []
  }
  const values = new Set<string>()
  for (const node of root.querySelectorAll('.doc-qr')) {
    const code = node.getAttribute('data-code')?.trim() ?? ''
    if (code) {
      values.add(code)
    }
  }
  for (const node of root.querySelectorAll('.doc-barcode')) {
    const type = resolveBarcodeType(node.getAttribute('data-barcode-type'))
    if (type !== 'qr') {
      continue
    }
    const code = node.getAttribute('data-code')?.trim() ?? ''
    if (code) {
      values.add(code)
    }
  }
  return [...values]
}

function resolveBarcodeType(raw: string | null | undefined): BarcodeType {
  const value = raw?.trim() ?? ''
  return isBarcodeType(value) ? value : 'code128'
}

export async function buildQrMap(values: string[]) {
  const entries = await Promise.all(
    values.map(async (value) => {
      const url = await QRCode.toDataURL(value, { margin: 1, width: 480, errorCorrectionLevel: 'M' })
      return [value, url] as const
    }),
  )
  return Object.fromEntries(entries) as Record<string, string>
}

export function embedVisualCodes(html: string, qrMap: Record<string, string>) {
  if (typeof DOMParser === 'undefined') {
    return html
  }
  const parsed = new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
  const root = parsed.getElementById('root')
  if (!root) {
    return html
  }

  for (const node of root.querySelectorAll('.doc-qr')) {
    const code = node.getAttribute('data-code')?.trim() ?? ''
    const src = qrMap[code]
    if (!src) {
      continue
    }
    const image = parsed.createElement('img')
    image.setAttribute('src', src)
    image.setAttribute('alt', code)
    image.setAttribute('class', 'doc-qr-image')
    // Размер QR из шаблона (мм), если задан.
    const sizeMm = Number(node.getAttribute('data-size'))
    if (Number.isFinite(sizeMm) && sizeMm >= 8 && sizeMm <= 80) {
      image.setAttribute('style', `width: ${sizeMm}mm; height: ${sizeMm}mm;`)
    }
    node.replaceWith(image)
    centerInlineWithQr(image)
  }

  for (const node of root.querySelectorAll('.doc-barcode')) {
    const code = node.getAttribute('data-code')?.trim() ?? ''
    const type = resolveBarcodeType(node.getAttribute('data-barcode-type'))
    if (type === 'qr') {
      const src = qrMap[code]
      if (!src) {
        continue
      }
      const image = parsed.createElement('img')
      image.setAttribute('src', src)
      image.setAttribute('alt', code)
      image.setAttribute('class', 'doc-qr-image')
      node.replaceWith(image)
      continue
    }
    const svg = barcodeSvgMarkup(code, type)
    if (!svg) {
      continue
    }
    const wrap = parsed.createElement('span')
    wrap.innerHTML = svg
    node.replaceWith(...Array.from(wrap.childNodes))
  }

  return root.innerHTML
}

/**
 * Текст и QR в одной строке выравниваем по центру друг относительно друга
 * (иначе крупный номер «прилипает» к верху, а QR — к низу ячейки).
 */
function centerInlineWithQr(image: Element) {
  const parent = image.parentElement
  if (!parent || parent.id === 'root') {
    return
  }
  const tag = parent.tagName
  const inline = tag === 'SPAN' || tag === 'B' || tag === 'STRONG' || tag === 'EM' || tag === 'I'
  const textAlign = (parent.closest('[style*="text-align"]')?.getAttribute('style') ?? '').match(
    /text-align\s*:\s*(left|center|right|justify)/i,
  )?.[1]
  const justify = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'
  const extra = inline
    ? 'display: inline-flex; align-items: center; column-gap: 0.25em; vertical-align: middle;'
    : `display: flex; align-items: center; justify-content: ${justify}; column-gap: 0.25em; flex-wrap: wrap;`
  const current = parent.getAttribute('style') ?? ''
  parent.setAttribute('style', current ? `${current.replace(/;?\s*$/, ';')} ${extra}` : extra)
}

function withLiveDocumentValues(values: Record<string, string>): Record<string, string> {
  const today = toIsoDate(new Date())
  return {
    ...values,
    // Одна дата документа = сегодня (в т.ч. старые шаблоны с document.today).
    'document.issuedAt': today,
    'document.today': today,
  }
}

export function prepareDocumentHtml(html: string, context: DocumentContext) {
  const values = withLiveDocumentValues(context.values)
  const liveContext: DocumentContext = { ...context, values }

  if (typeof DOMParser === 'undefined') {
    return interpolateTemplate(html, values)
  }

  const parsed = new DOMParser().parseFromString(`<div id="doc-root">${html}</div>`, 'text/html')
  const root = parsed.getElementById('doc-root')
  if (!root) {
    return interpolateTemplate(html, values)
  }

  for (const table of root.querySelectorAll('table')) {
    expandRepeatingTable(table, liveContext)
  }

  interpolateNode(root, values)
  // Пустой data-code после подстановки — только из явного barcode-поля источника, без подмены кодом.
  fillEmptyBarcodeCodes(root, values)
  // Тип штрихкода с карточки (EAN-8 / Code128 / …) — как в превью «По умолчанию».
  applyBarcodeTypes(root, values)
  return root.innerHTML
}

function fillEmptyBarcodeCodes(root: Element, values: Record<string, string>) {
  const fallback = (
    values['item.barcode'] ||
    values['part.barcode'] ||
    values['line.barcode'] ||
    ''
  ).trim()
  if (!fallback) {
    return
  }
  for (const node of root.querySelectorAll('.doc-barcode')) {
    const code = node.getAttribute('data-code')?.trim() ?? ''
    if (!code) {
      node.setAttribute('data-code', fallback)
    }
  }
}

function applyBarcodeTypes(root: Element, values: Record<string, string>) {
  const fromContext = resolveBarcodeType(
    values['item.barcodeType'] || values['barcode.type'] || values['barcodeType'],
  )
  for (const node of root.querySelectorAll('.doc-barcode')) {
    const existing = node.getAttribute('data-barcode-type')?.trim()
    if (existing && isBarcodeType(existing)) {
      continue
    }
    node.setAttribute('data-barcode-type', fromContext)
  }
}

function rowUsesRepeatingPrefix(row: HTMLTableRowElement, prefix: 'part' | 'line') {
  if (row.querySelector(`.doc-field[data-field^="${prefix}."]`)) {
    return true
  }
  return new RegExp(`\\{\\{\\s*${prefix}\\.`).test(row.innerHTML)
}

function expandRepeatingTable(table: HTMLTableElement, context: DocumentContext) {
  // Первая строка с полями part.* / line.* — шаблон повтора (в thead или tbody).
  let templateRow: HTMLTableRowElement | null = null
  let usesParts = false
  let usesLines = false
  for (const row of Array.from(table.rows)) {
    const parts = rowUsesRepeatingPrefix(row, 'part')
    const lines = rowUsesRepeatingPrefix(row, 'line')
    if (parts || lines) {
      templateRow = row
      usesParts = parts
      usesLines = lines
      break
    }
  }

  if (!templateRow) {
    return
  }

  const section = templateRow.parentElement
  if (!section) {
    return
  }

  // Для заказа «строка накладной» часто ставят по ошибке — подставляем состав запчастей.
  let source = usesParts ? context.parts : context.lines
  if (usesLines && !usesParts && source.length === 0 && context.parts.length > 0) {
    source = context.parts.map((part) => ({
      'line.name': part['part.name'] ?? '',
      'line.code': part['part.code'] ?? '',
      'line.article': part['part.article'] ?? '',
      'line.quantity': part['part.quantity'] ?? '',
      'line.unitName': part['part.unitName'] ?? '',
      'line.price': part['part.price'] ?? '',
      'line.amount': part['part.amount'] ?? part['part.price'] ?? '',
    }))
  }

  const templateClone = templateRow.cloneNode(true) as HTMLTableRowElement
  let cursor: Element | null = templateRow
  while (cursor) {
    const next: Element | null = cursor.nextElementSibling
    cursor.remove()
    cursor = next
  }

  const rows = source.length > 0 ? source : [{}]
  rows.forEach((row, index) => {
    const clone = templateClone.cloneNode(true) as HTMLTableRowElement
    interpolateNode(clone, {
      ...context.values,
      ...row,
      'part.index': String(index + 1),
      'line.index': String(index + 1),
    })
    // После заполнения: финальный проход по документу не должен затирать строки
    // снимком первой позиции из context.values.
    clone.setAttribute('data-doc-repeat', '1')
    section.append(clone)
  })
}

/**
 * Вложенные .doc-field (поле внутри поля) ломают печать: внешний токен
 * затирает внутренний своим значением. Оставляем самый глубокий токен.
 */
export function unwrapNestedDocFieldsHtml(html: string) {
  if (typeof DOMParser === 'undefined' || !html.includes('doc-field')) {
    return html
  }
  const parsed = new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')
  const root = parsed.getElementById('root')
  if (!root) {
    return html
  }
  unwrapNestedDocFields(root)
  return root.innerHTML
}

export function unwrapNestedDocFields(root: Element) {
  let guard = 0
  while (guard < 50) {
    guard += 1
    const outer = [...root.querySelectorAll<HTMLElement>('.doc-field[data-field]')].find((el) =>
      Boolean(el.querySelector('.doc-field[data-field]')),
    )
    if (!outer) {
      return
    }

    let leaf: HTMLElement | null = outer.querySelector<HTMLElement>('.doc-field[data-field]')
    if (!leaf) {
      return
    }

    for (;;) {
      const deeper: HTMLElement | null = leaf.querySelector<HTMLElement>('.doc-field[data-field]')
      if (!deeper) {
        break
      }
      leaf = deeper
    }

    outer.replaceWith(leaf)
  }
}

function interpolateNode(node: Element, values: Record<string, string>) {
  unwrapNestedDocFields(node)

  for (const element of node.querySelectorAll<HTMLElement>('.doc-field[data-field]')) {
    if (element.closest('tr[data-doc-repeat]')) {
      continue
    }
    // Только «листовые» токены: обёртка с вложенным полем не заполняется.
    if (element.querySelector('.doc-field[data-field]')) {
      continue
    }
    const key = element.getAttribute('data-field')?.trim() ?? ''
    if (!key) {
      continue
    }
    const dateFormat = element.getAttribute('data-date-format')?.trim() || undefined
    if (!(key in values) && !isResolvablePlaceholderKey(key)) {
      element.replaceChildren()
      continue
    }
    const raw = values[key]
    const resolved =
      raw == null || raw === '' ? '' : resolvePlaceholderValue(key, raw, dateFormat)
    setPreservedWhitespaceContent(element, resolved)
  }

  const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) {
    texts.push(walker.currentNode as Text)
  }
  for (const text of texts) {
    if (text.parentElement?.closest('.doc-field[data-field]')) {
      continue
    }
    if (text.parentElement?.closest('tr[data-doc-repeat]')) {
      continue
    }
    const next = interpolateTemplate(text.data, values)
    if (next === text.data) {
      continue
    }
    if (!next.includes('\n') && !next.includes('\r')) {
      text.data = next
      continue
    }
    // Плейсхолдер вне .doc-field: переносы → <br>, пробелы через pre-wrap на обёртке.
    const parent = text.parentNode
    if (!parent || !text.ownerDocument) {
      text.data = next
      continue
    }
    const wrap = text.ownerDocument.createElement('span')
    wrap.style.whiteSpace = 'pre-wrap'
    setPreservedWhitespaceContent(wrap, next)
    parent.replaceChild(wrap, text)
  }

  for (const element of node.querySelectorAll('[data-code], [src], [alt], [href]')) {
    for (const attr of ['data-code', 'src', 'alt', 'href']) {
      const value = element.getAttribute(attr)
      if (value?.includes('{{')) {
        element.setAttribute(attr, interpolateTemplate(value, values))
      }
    }
  }
}

function blockToHtml(block: TemplateBlock): string {
  if (block.type === 'html') {
    return block.html
  }
  if (block.type === 'heading') {
    return `<h${block.level}>${inlineHtml(block.text)}</h${block.level}>`
  }
  if (block.type === 'paragraph' || block.type === 'text') {
    return `<p>${inlineHtml(block.text)}</p>`
  }
  if (block.type === 'placeholder') {
    return `<p><span class="doc-field" data-field="${escapeAttr(block.key)}">{{${block.key}}}</span></p>`
  }
  if (block.type === 'image') {
    return `<p><img src="${escapeAttr(block.url)}" alt="${escapeAttr(block.alt)}" style="max-height: 12rem;"></p>`
  }
  if (block.type === 'qr') {
    return `<p><span class="doc-qr" data-code="${escapeAttr(block.value)}">QR</span></p>`
  }
  if (block.type === 'barcode') {
    return `<p><span class="doc-barcode" data-code="${escapeAttr(block.value)}">Штрихкод</span></p>`
  }
  if (block.type === 'table') {
    const head = `<thead><tr>${block.headers.map((header) => `<th>${inlineHtml(header)}</th>`).join('')}</tr></thead>`
    if (block.source === 'order.parts' || block.source === 'sale.lines') {
      const cells = block.columns.map((cell) => `<td>${inlineHtml(cell)}</td>`).join('')
      return `<table style="width: 100%; border-collapse: collapse;">${head}<tbody><tr>${cells}</tr></tbody></table>`
    }
    const body = block.cells
      .map((row) => `<tr>${row.map((cell) => `<td>${inlineHtml(cell)}</td>`).join('')}</tr>`)
      .join('')
    return `<table style="width: 100%; border-collapse: collapse;">${head}<tbody>${body}</tbody></table>`
  }
  return ''
}

function inlineHtml(value: string) {
  return escapeHtml(value).replace(FIELD_PATTERN, (_full, key: string, dateFormat?: string) => {
    const token = dateFormat ? `{{${key}|${dateFormat}}}` : `{{${key}}}`
    return `<span class="doc-field" data-field="${escapeAttr(key)}">${token}</span>`
  })
}

/** Текст поля с переносами строк и пробелами — как в форме (textarea). */
function setPreservedWhitespaceContent(element: HTMLElement, value: string) {
  const normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!normalized.includes('\n')) {
    element.textContent = normalized
    return
  }

  const doc = element.ownerDocument
  element.replaceChildren()
  const lines = normalized.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    element.appendChild(doc.createTextNode(lines[index] ?? ''))
    if (index < lines.length - 1) {
      element.appendChild(doc.createElement('br'))
    }
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapeAttr(value: string) {
  return escapeHtml(value).replaceAll('"', '&quot;')
}

export function barcodeSvgMarkup(value: string, type: Exclude<BarcodeType, 'qr'> | string = 'code128') {
  const resolved: Exclude<BarcodeType, 'qr'> =
    isBarcodeType(type) && type !== 'qr' ? type : 'code128'
  const rendered = renderLinearBarcode(resolved, value)
  if (rendered.kind === 'error') {
    return `<span class="doc-barcode-error">${escapeHtml(rendered.message)}</span>`
  }
  // Текст вне SVG: preserveAspectRatio=none на viewBox со <text> сжимал цифры по горизонтали.
  // meet сохраняет пропорции штрихов (иначе код плохо читается сканером).
  return (
    `<span class="doc-barcode-block">` +
    `<svg role="img" aria-label="${escapeAttr(rendered.payload)}" viewBox="0 0 ${rendered.width} ${rendered.height}" class="doc-barcode-svg" preserveAspectRatio="xMidYMid meet"><path d="${rendered.d}" stroke="black" stroke-width="1" fill="none"></path></svg>` +
    `<span class="doc-barcode-payload">${escapeHtml(rendered.payload)}</span>` +
    `</span>`
  )
}
