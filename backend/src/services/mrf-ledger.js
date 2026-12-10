export function kilogramsToMilli(value) {
  const text = String(value);
  if (!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/.test(text)) throw new TypeError('Invalid kilogram decimal.');
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

export function milliToKilograms(value) {
  const amount = BigInt(value);
  if (amount < 0n) throw new RangeError('Kilogram amount cannot be negative.');
  return `${amount / 1000n}.${String(amount % 1000n).padStart(3, '0')}`;
}

export function allocateFifoLots(lots, requestedMilliKg) {
  let remaining = BigInt(requestedMilliKg);
  if (remaining <= 0n) throw new RangeError('Allocation must be greater than zero.');
  const allocations = [];
  for (const lot of lots) {
    const available = kilogramsToMilli(lot.quantityKg) - kilogramsToMilli(lot.allocatedKg || '0');
    if (available <= 0n) continue;
    const take = available < remaining ? available : remaining;
    allocations.push({ movementId: Number(lot.movementId), quantityKg: milliToKilograms(take) });
    remaining -= take;
    if (!remaining) break;
  }
  return { allocations, remainingMilliKg: remaining };
}
