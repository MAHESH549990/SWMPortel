import { z } from 'zod';

export const pickupRequestSchema = z.object({
  desiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  allocations: z.array(z.object({
    dailyLogId: z.number().int().positive(),
    requestedWeightKg: z.number().finite().positive().max(1_000_000_000),
  })).min(1).max(20),
}).strict().superRefine((value, context) => {
  const ids = value.allocations.map((row) => row.dailyLogId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['allocations'], message: 'A daily record can only appear once in a pickup request.' });
});

export const pickupAssignmentSchema = z.object({
  driverUserId: z.number().int().positive(),
  vehicleNumber: z.string().trim().min(2).max(32),
  scheduledAt: z.string().datetime({ offset: true }),
}).strict();
