import { z } from 'zod';

const dateValue = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid evidence date.');
const optionalId = z.number().int().positive().safe().nullable().optional();
const customScalar = z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()]);

export const documentaryEvidenceSchema = z.object({
  evidenceDate: dateValue,
  categoryId: z.number().int().positive().safe(),
  quantityKg: z.string().regex(/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/).refine((value) => /[1-9]/.test(value), 'Quantity must be greater than zero.'),
  dailyWasteLogId: optionalId,
  pickupId: optionalId,
  mrfMovementId: optionalId,
  weighbridgeSlipNumber: z.string().trim().max(120).default(''),
  recyclerName: z.string().trim().min(2).max(190),
  pcbRegistration: z.string().trim().max(190).default(''),
  gstInvoiceNumber: z.string().trim().max(120).default(''),
  ewayBillNumber: z.string().trim().max(120).default(''),
  customFields: z.record(z.string(), customScalar).default({}),
}).strict();

export function isCalendarDate(value) {
  return dateValue.safeParse(value).success;
}
