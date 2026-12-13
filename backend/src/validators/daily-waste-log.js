import { z } from 'zod';

import { packingSchema, preciseWeight } from '../services/bags.js';

export const dailyWasteLogSchema = z.object({
  disclosureId: z.number().int().positive(),
  measuredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
  }, 'Enter a valid calendar date.'),
  measuredWeightKg: preciseWeight,
  packing: packingSchema.optional(),
  moisturePercent: z.number().finite().min(0).max(100).nullable().optional(),
  notes: z.string().trim().max(1000).default(''),
  customFields: z.record(z.string(), z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()])).default({}),
}).strict();
