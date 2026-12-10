const DAY_MS = 86_400_000;

export function dateInTimeZone(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dateOnly(value) {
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
