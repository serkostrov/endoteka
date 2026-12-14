import { z } from 'zod'

/** Серийный номер: латинские буквы, цифры и знаки (- / . пробел). Русские буквы нельзя. */
export const SERIAL_CYRILLIC_MESSAGE = 'В серийном номере нельзя русские буквы — только латиница и цифры'

const serialNumberField = z
  .string()
  .trim()
  .min(1, 'Укажите серийный номер')
  .refine((value) => !/[А-Яа-яЁё]/.test(value), SERIAL_CYRILLIC_MESSAGE)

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
