import { z } from 'zod'

/**
 * Серийный номер: основной вариант — латиница и цифры, но буквы любого языка разрешены (15.12.2026).
 * Если есть кириллица, форма не блокируется — под полем показывается красное предупреждение
 * (SerialCyrillicWarning).
 */
const serialNumberField = z.string().trim().min(1, 'Укажите серийный номер')

/** Русские буквы в строке (без повторов) — для предупреждения под полем серийного номера. */
export function findCyrillicLetters(value: string): string[] {
  return [...new Set(value.match(/[\u0400-\u04FF]/g) ?? [])]
}

export const deviceClassificationSchema = z.object({
  groupId: z.string(),
  brandId: z.string(),
  modelId: z.string(),
  modificationId: z.string(),
})

export const createDeviceSchema = deviceClassificationSchema.extend({
  serialNumber: serialNumberField,
  customerId: z.string(),
})

export const editDeviceSchema = deviceClassificationSchema.extend({
  serialNumber: serialNumberField,
})

export type DeviceClassificationFormValues = z.infer<typeof deviceClassificationSchema>
export type CreateDeviceFormValues = z.infer<typeof createDeviceSchema>
export type EditDeviceFormValues = z.infer<typeof editDeviceSchema>
