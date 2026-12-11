import { z } from 'zod';

const contactSchema = z.object({
  name: z.string().trim().max(120).default(''),
  designation: z.string().trim().max(120).default(''),
  mobile: z.string().trim().max(32).default('').refine((v) => !v || /^[+\d().\s-]{7,32}$/.test(v), 'Enter a valid phone number.'),
  email: z.union([z.literal(''), z.string().trim().email().max(190)]).default(''),
}).strict();

export const clientProfileSchema = z.object({
  companyName: z.string().trim().max(190).default(''),
  address: z.string().trim().max(5000).default(''),
  geofence: z.object({ minLat: z.number().min(-90).max(90).nullable(), minLng: z.number().min(-180).max(180).nullable(), maxLat: z.number().min(-90).max(90).nullable(), maxLng: z.number().min(-180).max(180).nullable() }).strict(),
  contacts: z.array(contactSchema).length(3),
  productsManufactured: z.string().trim().max(5000).default(''),
  productionCapacity: z.number().min(0).nullable(),
  productionCapacityUnit: z.string().trim().max(32).default(''),
  cpcbPortalId: z.string().trim().max(190).default(''),
  manpower: z.number().int().min(0).max(10000000).nullable(),
  otherDetails: z.string().trim().max(10000).default(''),
  customFields: z.record(z.string(), z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()])).default({}),
  reason: z.string().trim().max(1000).default(''),
  version: z.number().int().positive().nullable().default(null),
}).strict().superRefine((value, ctx) => {
  const points = Object.values(value.geofence);
  const any = points.some((point) => point !== null);
  if (any && points.some((point) => point === null)) ctx.addIssue({ code: 'custom', path: ['geofence'], message: 'Provide all four geofence bounds or leave them blank.' });
  if (any && value.geofence.minLat > value.geofence.maxLat) ctx.addIssue({ code: 'custom', path: ['geofence', 'minLat'], message: 'Minimum latitude must not exceed maximum latitude.' });
  if (any && value.geofence.minLng > value.geofence.maxLng) ctx.addIssue({ code: 'custom', path: ['geofence', 'minLng'], message: 'Minimum longitude must not exceed maximum longitude.' });
});
