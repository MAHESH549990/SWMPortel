const DAY_MS = 86_400_000;

export function dateInTimeZone(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dateOnly(value) {
  // mysql2 maps DATE to midnight in the connection's configured timezone (UTC).
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString().slice(0,10) : null;
  const text = String(value ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === text ? text : null;
}

export function documentExpirySeverity(validUntil, today, daysBefore) {
  const expiry = dateOnly(validUntil);
  const current = dateOnly(today);
  if (!expiry || !current || !Number.isInteger(Number(daysBefore)) || Number(daysBefore) < 0) return null;
  const daysRemaining = Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${current}T00:00:00Z`)) / DAY_MS);
  if (daysRemaining > Number(daysBefore)) return null;
  return { daysRemaining, severity: daysRemaining <= 0 ? 'error' : 'warning' };
}

function milliKg(value) {
  const text = String(value ?? '').trim();
  if (!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

export function exceedsWeightThreshold(measuredKg, thresholdKg) {
  const measured = milliKg(measuredKg);
  const threshold = milliKg(thresholdKg);
  return measured !== null && threshold !== null && threshold > 0n && measured > threshold;
}

// Use the oldest outstanding measurement, including before the first pickup.
// Clamp calendar intervals to the last valid day of the target month.
export function collectionDueOn(start, frequency, customDays) {
  if (!dateOnly(start)) return null;
  const first = new Date(dateOnly(start) + 'T00:00:00Z');
  const days = frequency === 'weekly' ? 7 : frequency === 'custom_days' ? Number(customDays) : null;
  if (Number.isInteger(days) && days > 0 && days <= 65535) {
    return new Date(first.getTime() + days * DAY_MS).toISOString().slice(0, 10);
  }
  const months = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 }[frequency];
  if (!Number.isInteger(months)) return null;
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + months + 1, 0));
  last.setUTCDate(Math.min(first.getUTCDate(), last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

export function collectionAlert(row, today) {
  const weight = milliKg(row.measuredKg);
  if (weight === null || weight <= 0n || !dateOnly(today)) return null;
  const limit = milliKg(row.thresholdKg);
  const reached = limit !== null && limit > 0n && weight >= limit;
  const dueOn = collectionDueOn(row.measuredOn, row.frequency, row.customDays);
  const overdue = dueOn !== null && dueOn <= today;
  if (!reached && !overdue) return null;
  return { reached, overdue, dueOn };
}

export function reminderEventKey({ ruleId, kind, sourceId, repeatEveryDays = null, date = new Date(), timeZone = 'Asia/Kolkata' }) {
  const base = `compliance:r${Number(ruleId)}:${kind}:${Number(sourceId)}`;
  if (!Number.isSafeInteger(Number(ruleId)) || Number(ruleId) < 1 || !Number.isSafeInteger(Number(sourceId)) || Number(sourceId) < 1) throw new TypeError('Compliance reminder identifiers must be positive integers.');
  const interval = Number(repeatEveryDays);
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) return `${base}:once`;
  const dayNumber = Math.floor(Date.parse(`${dateInTimeZone(date, timeZone)}T00:00:00Z`) / DAY_MS);
  return `${base}:period${Math.floor(dayNumber / interval)}`;
}

export function reminderRunKey(date = new Date(), timeZone = 'Asia/Kolkata') {
  const timestamp = date instanceof Date ? date.valueOf() : new Date(date).valueOf();
  if (!Number.isFinite(timestamp)) throw new TypeError('Reminder run time must be a valid date.');
  return `compliance:${dateInTimeZone(new Date(timestamp), timeZone)}:${Math.floor(timestamp / (15 * 60_000))}`;
}

export function operationalAlertEventKey({ kind, sourceId, userId }) {
  if (!['pickup_overdue', 'pickup_gps_stale'].includes(kind)
      || !Number.isSafeInteger(Number(sourceId)) || Number(sourceId) < 1
      || !Number.isSafeInteger(Number(userId)) || Number(userId) < 1) {
    throw new TypeError('Operational alert identifiers must be valid.');
  }
  return `operational:${kind}:${Number(sourceId)}:u${Number(userId)}`;
}

export { dateOnly };
