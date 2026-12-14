-- =============================================================================
-- Поправка к 20261214120000_order_office_files.sql (14.12.2026).
--
-- Старое правило order_attachments_payload разрешало файл только для
-- kind = 'photo' / 'pdf', поэтому Word и Excel (kind = 'file') не сохранялись:
-- «Не удалось зарегистрировать файл».
-- Пересоздаём правило: то же самое, плюс 'file'. Старые строки ему подходят.
-- =============================================================================

alter table public.order_attachments
  drop constraint if exists order_attachments_payload;

alter table public.order_attachments
  add constraint order_attachments_payload check (
    (kind = 'url' and url is not null and file_path is null)
    or (kind in ('photo', 'pdf', 'file') and file_path is not null)
  );
