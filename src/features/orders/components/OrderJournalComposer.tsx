import { ArrowRight, Paperclip, Plus, SquareCheck, X } from 'lucide-react'
import { type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import {
  ORDER_FILE_ACCEPT,
  ORDER_JOURNAL_MAX_FILES,
  ORDER_JOURNAL_NOTE_MAX_LENGTH,
} from '@/lib/constants/orders'
import { getErrorMessage } from '@/lib/errors'
import { useSheetDirty } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

import { validateOrderUploadFile } from '../services/orders-service'

/** Поле растёт вверх до ~7 строк, дальше — прокрутка. */
const COMPOSER_MAX_HEIGHT_PX = 160

export type OrderJournalComposerSubmit = {
  text: string
  files: File[]
}

/** Какие файлы можно прикрепить; по умолчанию — правила заказа. */
export type ComposerFileRules = { accept: string; validate: (file: File) => void }

const ORDER_FILE_RULES: ComposerFileRules = { accept: ORDER_FILE_ACCEPT, validate: validateOrderUploadFile }

/** Добавить файлы в сообщение снаружи (перетащили в историю). Не отправляет. */
export type OrderJournalComposerHandle = { addFiles: (files: File[]) => void }

type OrderJournalComposerProps = {
  ref?: Ref<OrderJournalComposerHandle>
  /** null — прикреплять файлы нельзя. */
  fileRules?: ComposerFileRules | null
  disabled?: boolean
  pending?: boolean
  hint?: string
  onSubmit: (payload: OrderJournalComposerSubmit) => void | Promise<void>
  onCreateTask?: () => void
}

export function OrderJournalComposer({
  ref,
  fileRules = ORDER_FILE_RULES,
  disabled = false,
  pending = false,
  hint,
  onSubmit,
  onCreateTask,
}: OrderJournalComposerProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const busy = disabled || pending || sending
  const trimmed = text.trim()
  const canSend = !busy && (trimmed.length > 0 || files.length > 0)
  const composerDirty = trimmed.length > 0 || files.length > 0
  useSheetDirty(composerDirty, persistDraft)

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) {
      return
    }
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT_PX)}px`
  }, [text])

  function closeMenu() {
    setMenuOpen(false)
  }

  function addFiles(incoming: File[]) {
    const next: File[] = [...files]
    for (const file of incoming) {
      try {
        fileRules?.validate(file)
      } catch (error) {
        toast.error(`${file.name}: ${getErrorMessage(error)}`)
        continue
      }

      if (next.length >= ORDER_JOURNAL_MAX_FILES) {
        toast.error(`Можно прикрепить не больше ${ORDER_JOURNAL_MAX_FILES} файлов сразу.`)
        break
      }

      next.push(file)
    }

    setFiles(next)
  }

  useImperativeHandle(ref, () => ({
    addFiles: (incoming) => {
      if (busy || !fileRules) return
      addFiles(incoming)
      // Сразу можно дописать комментарий к файлу.
      textareaRef.current?.focus()
    },
  }))

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (selected.length > 0) {
      addFiles(selected)
    }
  }

  async function persistDraft() {
    if (canSend) {
      if (trimmed.length > ORDER_JOURNAL_NOTE_MAX_LENGTH) {
        throw new Error(`Текст не должен превышать ${ORDER_JOURNAL_NOTE_MAX_LENGTH} символов.`)
      }
      await onSubmit({ text: trimmed, files })
      setText('')
      setFiles([])
      return
    }

    throw new Error('Допишите комментарий или прикрепите файл')
  }

  async function send() {
    if (!canSend) {
      return
    }
    if (trimmed.length > ORDER_JOURNAL_NOTE_MAX_LENGTH) {
      toast.error(`Текст не должен превышать ${ORDER_JOURNAL_NOTE_MAX_LENGTH} символов.`)
      return
    }

    setSending(true)
    try {
      await onSubmit({ text: trimmed, files })
      setText('')
      setFiles([])
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSending(false)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    void send()
  }

  return (
    <div className="px-3 pt-1 pb-3">
      <div className="rounded-[14px] bg-card p-2 shadow-[0_1px_3px_rgba(33,37,41,.10)]">
        {files.length > 0 ? (
          <ul className="mb-2 flex flex-wrap gap-1.5 px-1 pt-1">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${index}`}
                className="flex max-w-full items-center gap-1 rounded-lg border bg-[#F8F9FA] px-2 py-1 text-xs"
              >
                <Paperclip className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{file.name}</span>
                <button
                  type="button"
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label={`Убрать ${file.name}`}
                  disabled={busy}
                  onClick={() => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex items-end gap-2">
          <input
            ref={fileInput}
            type="file"
            accept={fileRules?.accept}
            multiple
            className="sr-only"
            disabled={busy}
            onChange={onFileChange}
          />
          {fileRules || onCreateTask ? (
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={busy}
                aria-label={menuOpen ? 'Закрыть меню' : 'Добавить файл или задачу'}
                aria-expanded={menuOpen}
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-[9px] transition-colors duration-[180ms] disabled:opacity-50',
                  menuOpen ? 'bg-[#343A40] text-white' : 'bg-[#F1F3F5] text-[#343A40] hover:bg-[#E9ECEF]',
                )}
              >
                <Plus
                  className="size-5 transition-transform duration-[220ms] ease-[cubic-bezier(.3,.7,.4,1.3)]"
                  style={{ transform: menuOpen ? 'rotate(135deg)' : 'rotate(0deg)' }}
                  aria-hidden="true"
                />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" side="top" sideOffset={10} className="w-60 rounded-xl p-1.5">
              <div className="flex flex-col">
                {fileRules ? (
                  <AttachChoice
                    icon={<Paperclip className="size-[18px]" />}
                    title="Файл или фото"
                    onClick={() => {
                      closeMenu()
                      window.setTimeout(() => fileInput.current?.click(), 0)
                    }}
                  />
                ) : null}
                {onCreateTask ? (
                  <AttachChoice
                    icon={<SquareCheck className="size-[18px]" />}
                    title="Задача"
                    onClick={() => {
                      closeMenu()
                      onCreateTask()
                    }}
                  />
                ) : null}
              </div>
            </PopoverContent>
          </Popover>
          ) : null}
          <Textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            disabled={busy}
            rows={1}
            maxLength={ORDER_JOURNAL_NOTE_MAX_LENGTH}
            placeholder="Напишите комментарий…"
            aria-label="Комментарий. Enter — отправить, Shift+Enter — новая строка"
            className="field-sizing-fixed max-h-40 min-h-9 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-1.5 py-2 text-[14.5px] leading-5 shadow-none focus-visible:ring-0"
          />
          <button
            type="button"
            disabled={!canSend}
            aria-label="Отправить"
            className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40"
            onClick={() => void send()}
          >
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>
      {hint ? <p className="mt-1.5 px-1 text-[11px] leading-4 text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function AttachChoice({
  icon,
  title,
  onClick,
}: {
  icon: ReactNode
  title: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] hover:bg-accent"
      onClick={onClick}
    >
      <span className="flex shrink-0 items-center justify-center text-[#495057]">{icon}</span>
      <span>{title}</span>
    </button>
  )
}
