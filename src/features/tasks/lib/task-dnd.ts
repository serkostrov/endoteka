/** Тип данных при перетаскивании задачи (из списка — в папку в меню или на новое место). */
export const TASK_DRAG_MIME = 'application/x-endoteka-task'

export function readDraggedTaskId(event: { dataTransfer: DataTransfer }): string | null {
  const value = event.dataTransfer.getData(TASK_DRAG_MIME)
  return value || null
}

export function isTaskDrag(event: { dataTransfer: DataTransfer }) {
  return Array.from(event.dataTransfer.types).includes(TASK_DRAG_MIME)
}
