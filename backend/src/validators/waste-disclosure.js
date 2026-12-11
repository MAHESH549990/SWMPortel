import { z } from 'zod';

export const wasteDisclosureSchema = z.object({
  categoryId: z.number().int().positive(),
  estimatedGenerationKgDay: z.number().min(0).max(1_000_000_000).nullable(),
  disposalMode: z.string().trim().max(80).default(''),
  agencyName: z.string().trim().max(190).default(''),
  ukpcbAuthorizationNumber: z.string().trim().max(190).default(''),
  cpcbAuthorizationNumber: z.string().trim().max(190).default(''),
  authorizationDocumentReference: z.string().trim().max(255).default(''),
  disposalFrequency: z.enum(['weekly','monthly','quarterly','half_yearly','yearly','custom_days']).nullable(),
  customIntervalDays: z.number().int().min(1).max(365).nullable(),
  weightThresholdKg: z.number().min(0).max(1_000_000_000).nullable(),
  agencySelection: z.enum(['bid','direct','other']).nullable(),
  biddingFrequency: z.string().trim().max(120).default(''),
  customFields: z.record(z.string(), z.union([z.string().max(2000), z.number().finite(), z.boolean()])).default({}),
  reason: z.string().trim().max(1000).default(''),
  version: z.number().int().positive().nullable().default(null),
}).strict().superRefine((value, context) => {
  if (value.disposalFrequency === 'custom_days' && value.customIntervalDays === null) context.addIssue({ code: 'custom', path: ['customIntervalDays'], message: 'Enter the custom disposal interval in days.' });
  if (value.disposalFrequency !== 'custom_days' && value.customIntervalDays !== null) context.addIssue({ code: 'custom', path: ['customIntervalDays'], message: 'Custom days are only used with custom frequency.' });
});

export function validateDynamicFields(values, definitions) {
  const issues = [];
  const allByKey = new Map(definitions.map((field) => [field.field_key, field]));
  const active = definitions.filter((field) => field.active !== false);
  const activeByKey = new Map(active.map((field) => [field.field_key, field]));
  for (const key of Object.keys(values)) if (!allByKey.has(key)) issues.push(`Unknown custom field: ${key}.`);
  for (const [key, value] of Object.entries(values)) {
    const field = activeByKey.get(key) || allByKey.get(key);
    if (value === '' || value == null) continue;
    validateValue(value, field, issues);
  }
  for (const field of active) {
    const value = values[field.field_key];
    const empty = value === undefined || value === null || value === '';
    if (field.is_required && empty) issues.push(`${field.label} is required.`);
  }
  return issues;
}

function validateValue(value, field, issues) {
  if (field.field_type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) issues.push(`${field.label} must be a number.`);
  if (field.field_type === 'date' && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)))) issues.push(`${field.label} must be a valid date.`);
  if (['text','textarea'].includes(field.field_type) && (typeof value !== 'string' || value.length > 2000)) issues.push(`${field.label} must be text of at most 2,000 characters.`);
  if (field.field_type === 'select') {
    const options = typeof field.options === 'string' ? JSON.parse(field.options) : field.options || [];
    if (typeof value !== 'string' || !options.includes(value)) issues.push(`Choose a valid option for ${field.label}.`);
  }
}

export function requiredWasteDisclosureIssues(value, categoryName) {
  const issues = [];
  if (value.estimatedGenerationKgDay === null) issues.push('Estimated generation is required.');
  if (!value.disposalMode) issues.push('Present disposal mode is required.');
  if (!value.disposalFrequency) issues.push('Disposal frequency is required.');
  if (!value.agencySelection) issues.push('Choose how the disposal agency is selected.');
  if (!value.agencyName && value.agencySelection !== 'other') issues.push('Enter the agency name, or choose Other if not applicable.');
  if (categoryName === 'Other' && !value.disposalMode) issues.push('Describe the waste stream in present disposal mode.');
  return issues;
}
