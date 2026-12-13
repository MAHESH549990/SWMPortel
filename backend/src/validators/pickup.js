import { z } from 'zod';

import { labelList } from '../services/bags.js';

const kg = z.number().finite().nonnegative().max(1_000_000_000).refine(
  value => Number(value.toFixed(3)) === value, 'Enter weights to at most three decimal places.',
);

export const pickupRequestSchema = z.object({
  desiredDate: z.iso.date().nullable().optional(),
  allocations: z.array(z.object({
    dailyLogId: z.number().int().positive(),
    bagIds: z.array(z.number().int().positive()).min(1).max(100).optional(),
    requestedWeightKg: kg.refine(value => value > 0, 'Request a positive quantity.'),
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

export const driverTrackingStartSchema = z.object({
  consent: z.literal(true),
}).strict();

export const driverTrackingPointSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().positive().max(5000),
  speed: z.number().finite().min(0).max(150).nullable().optional(),
  bearing: z.number().finite().min(0).max(360).nullable().optional(),
  time: z.number().finite().int().positive(),
}).strip();

export const driverPickupSubmissionSchema = z.object({
  bagCodes: labelList,
  revision: z.number().int().positive().optional(),
  allocations: z.array(z.object({
    dailyLogId: z.number().int().positive(),
    collectedWeightKg: kg,
  }).strict()).min(1).max(20),
  moisturePercent: z.number().finite().min(0).max(100).nullable().optional(),
  vendorName: z.string().trim().max(190).default(''),
  gpsLat: z.number().finite().min(-90).max(90),
  gpsLng: z.number().finite().min(-180).max(180),
  gpsAccuracyM: z.number().finite().positive().max(50_000),
  gpsCapturedAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(1000).default(''),
}).strict().superRefine((value, context) => {
  const ids = value.allocations.map((row) => row.dailyLogId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['allocations'], message: 'A pickup source can only be submitted once.' });
  if (value.allocations.every((row) => row.collectedWeightKg === 0)) context.addIssue({ code: 'custom', path: ['allocations'], message: 'Enter a collected quantity for at least one source.' });
});

export const pickupReviewSchema = z.object({
  revision: z.number().int().positive().optional(),
  decision: z.enum(['reviewed', 'exception', 'correction']),
  remarks: z.string().trim().max(1000).default(''),
}).strict().superRefine((value, context) => {
  if (value.decision !== 'reviewed' && !value.remarks) context.addIssue({ code: 'custom', path: ['remarks'], message: 'Explain what needs attention or correction.' });
});

export const pickupConfirmationSchema = z.object({
  decision: z.enum(['confirmed', 'disputed']),
  code: z.string().regex(/^\d{6}$/).optional(),
  remarks: z.string().trim().max(1000).default(''),
}).strict().superRefine((value, context) => {
  if (value.decision === 'disputed' && !value.remarks) context.addIssue({ code: 'custom', path: ['remarks'], message: 'Explain what needs to be reviewed.' });
});
