import { useState } from 'react'

/**
 * Миниатюра фото: сначала лёгкая уменьшенная копия, при ошибке — исходный файл.
 * Полный файл без миниатюры браузер загружает только когда картинка видна (lazy).
 */
export function ThumbImage({
  thumb,
  full,
  alt = '',
  className,
}: {
  thumb: string | null | undefined
  full: string
  alt?: string
  className?: string
}) {
  const [useFull, setUseFull] = useState(!thumb)
  return (
    <img
      src={useFull || !thumb ? full : thumb}
      alt={alt}
      draggable={false}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (!useFull) setUseFull(true)
      }}
    />
  )
}
