import { z } from 'zod';

const kg = (allowZero = false) => z.string()
  .regex(/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/)
  .refine((value) => allowZero || /[1-9]/.test(value), allowZero ? 'Enter a valid weight.' : 'Weight must be greater than zero.');

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a valid received date.');

export const qualityAssessmentSchema = z.object({
  sourceMovementId: z.number().int().positive().safe(),
  grade: z.enum(['A', 'B', 'C', 'nonconforming']),
  sampledKg: kg(),
  contaminatedKg: kg(true).default('0'),
  moisturePercent: z.number().min(0).max(100).nullable().default(null),
  sampleMethod: z.string().trim().max(120).default(''),
  findings: z.string().trim().max(1000).default(''),
}).strict().superRefine((value, context) => {
  const sampled = kilogramsToMilliExact(value.sampledKg);
  const contaminated = kilogramsToMilliExact(value.contaminatedKg);
  if (sampled !== null && contaminated !== null && contaminated > sampled) {
    context.addIssue({ code: 'custom', path: ['contaminatedKg'], message: 'Contaminated weight cannot exceed the sampled quantity.' });
  }
});

export const recyclerReceiptSchema = z.object({
  dispatchMovementId: z.number().int().positive().safe(),
  recyclerName: z.string().trim().min(2).max(190),
  recyclerAuthorization: z.string().trim().max(190).default(''),
  receiptReference: z.string().trim().min(2).max(120),
  receivedOn: calendarDate,
  receivedKg: kg(true),
  varianceReason: z.string().trim().max(1000).default(''),
  remarks: z.string().trim().max(1000).default(''),
}).strict();

export const mrfEvidenceMetadataSchema = z.object({
  entityType: z.enum(['mrf_quality_assessment', 'mrf_recycler_receipt']),
  originalName: z.string().trim().min(1).max(180),
  documentType: z.string().trim().min(2).max(80),
}).strict();

export function kilogramsToMilliExact(value) {
  const text = String(value ?? '');
  if (!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}
