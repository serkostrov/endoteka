import { DiagnosticJournalEvent } from '@/features/diagnostics/constants'
import { OrderJournalEventType } from '@/lib/constants/orders'
import { TaskJournalEvent } from '@/lib/constants/tasks'

export function orderJournalEventTypeLabel(eventType: string, summary = '') {
  if (eventType === 'total_changed' || /^сумма\b/i.test(summary.trim()) || /изменена сумма/i.test(summary)) {
    return 'Сумма'
  }
  if (eventType === DiagnosticJournalEvent.Created || eventType === DiagnosticJournalEvent.Updated) {
    return 'Диагностика'
  }
  if (eventType === DiagnosticJournalEvent.StatusChanged) {
    return 'Статус'
  }
  if (eventType === TaskJournalEvent.Created || eventType === TaskJournalEvent.Completed || eventType === TaskJournalEvent.Deleted) {
    return 'Задача'
  }
  if (
    eventType === 'part_added' ||
    eventType === 'part_removed' ||
    eventType === 'part_updated' ||
    eventType === 'parts_consumed' ||
    eventType === 'parts_returned'
  ) {
    if (eventType === 'parts_consumed' || eventType === 'parts_returned') {
      if (/^добавлена позиция/i.test(summary.trim())) {
        return 'Запчасть'
      }
      return 'Склад'
    }
    return 'Запчасть'
  }
  if (eventType === 'service_added' || eventType === 'service_removed' || eventType === 'service_updated') {
    return 'Услуга'
  }
  if (eventType === 'repair_choice') {
    return 'Согласование'
  }
  if (eventType === 'recommended_updated') {
    return 'Рекомендованный ремонт'
  }
  if (eventType.startsWith('doc_')) {
    return 'Файлы'
  }
  if (eventType === 'responsible_assigned') {
    return 'Назначение'
  }
  if (eventType === 'customer_changed') {
    return 'Клиент'
  }
  if (eventType === 'device_changed') {
    return 'Прибор'
  }
  if (eventType === 'order_updated') {
    return 'Изменения'
  }
  if (eventType === OrderJournalEventType.Comment) {
    return 'Комментарий'
  }
  if (eventType === OrderJournalEventType.Attachment) {
    return 'Файл'
  }
  return 'Событие'
}
