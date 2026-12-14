import { useMemo } from 'react'

import type { OrderJournalEvent } from '@/features/diagnostics/services/diagnostics-service'
import { ActivityFeedView } from '@/features/orders/components/OrderActivityFeed'

import {
  useAddAssemblyJournalNote,
  useAssemblyAttachments,
  useAssemblyJournal,
  useDeleteAssemblyAttachment,
  useUploadAssemblyFile,
} from '../hooks/use-assembly'

type AssemblyActivityFeedProps = {
  orderId: string
  orderNumber?: string
  hideHeader?: boolean
}

/** История сборки — та же лента-«мессенджер», что и в заказе (фильтр, облачка, задачи). */
export function AssemblyActivityFeed({ orderId, orderNumber, hideHeader = false }: AssemblyActivityFeedProps) {
  const historyQuery = useAssemblyJournal(orderId)
  const attachmentsQuery = useAssemblyAttachments(orderId)
  const addNote = useAddAssemblyJournalNote(orderId)
  const upload = useUploadAssemblyFile(orderId)
  const removeAttachment = useDeleteAssemblyAttachment(orderId)

  // У журнала сборки нет поля «изменения» — приводим к общему виду ленты.
  const events = useMemo<OrderJournalEvent[] | undefined>(
    () => historyQuery.data?.map((event) => ({ ...event, changes: [] })),
    [historyQuery.data],
  )

  return (
    <ActivityFeedView
      orderId={orderId}
      orderNumber={orderNumber}
      hideHeader={hideHeader}
      taskContext="assembly"
      subtitle="События, файлы и задачи сборки"
      events={events}
      isLoading={historyQuery.isLoading}
      error={historyQuery.error}
      attachments={attachmentsQuery.data}
      pending={addNote.isPending || upload.isPending}
      deleting={removeAttachment.isPending}
      onAddNote={async (text) => {
        await addNote.mutateAsync(text)
      }}
      onUpload={async (file) => {
        await upload.mutateAsync({ file, caption: '' })
      }}
      onDeleteAttachment={async (item) => {
        await removeAttachment.mutateAsync({ id: item.id, filePath: item.filePath ?? null })
      }}
    />
  )
}
