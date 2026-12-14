import { z } from 'zod';

const id = z.number().int().positive().safe();
const value = (max, min = 1) => z.string().trim().min(min).max(max).regex(/^[^\u0000-\u001f\u007f]*$/u);
const base = { facilityId: id, categoryId: id, originalName: value(180) };
export const vendorSchema = z.object({
  ...base,
  recipientName: value(190,2), address: value(500,3), contact: value(80,3),
  pcbNumber: value(190,2), validFrom: z.iso.date(), validUntil: z.iso.date(),
}).strict().refine(v => v.validUntil >= v.validFrom, 'Authorization expiry precedes the start date.');

export const reviewVendorSchema = z.object({
  decision: z.enum(['approved','rejected','revoked']),
  note: z.string().trim().min(3).max(500),
}).strict();

export const dispatchSchema = z.object({
  ...base,
  authorizationId:id, requestKey:z.uuid(),
  quantityKg:z.string().regex(/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/).refine(s => /[1-9]/.test(s),'Enter a positive weight.'),
  vehicle:value(32,2), invoice:value(100), invoiceDate:z.iso.date(), slip:value(120),
  ewayBill:value(120), po:z.string().trim().max(120).default(''), so:z.string().trim().max(120).default(''),
  remarks:z.string().trim().max(1000).default(''),
}).strict();

export function authorizationState(row,today) {
  if (!row?.proofFileId) return 'missing';
  if (row.status !== 'approved') return row.status;
  if (!row.reviewedBy || !row.reviewedAt || !row.reviewNote) return 'unverified';
  if (!z.iso.date().safeParse(row.validFrom).success || !z.iso.date().safeParse(row.validUntil).success ||
      row.validFrom > row.validUntil || !z.iso.date().safeParse(today).success) return 'unverified';
  if (row.validFrom > today) return 'future';
  if (row.validUntil < today) return 'expired';
  return 'approved';
}
