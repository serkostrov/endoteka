import { useId, type KeyboardEventHandler, type MouseEventHandler } from 'react'
import { Search, X } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { searchFieldClass, searchIconClass } from './search-field-style'

type SearchInputProps = {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  className?: string
  disabled?: boolean
  onClick?: MouseEventHandler<HTMLInputElement>
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>
}

export function SearchInput({
  value,
  onChange,
  label,
  placeholder = 'Поиск',
  className,
  disabled = false,
  onClick,
  onKeyDown,
}: SearchInputProps) {
  const id = useId()

  return (
    <div data-slot="search-input" className={cn('relative w-full min-w-0 max-w-sm', className)}>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <Search
        className={cn(
          'pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2',
          searchIconClass(Boolean(value)),
        )}
        aria-hidden="true"
      />
      <Input
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onClick={onClick}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className={cn('h-9 pl-8', value && !disabled && 'pr-8', searchFieldClass)}
        type="search"
        autoComplete="off"
      />
      {value && !disabled ? (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-[#174EA6] hover:bg-[#D0E0F5]"
          aria-label="Очистить поиск"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
