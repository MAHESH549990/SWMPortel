import { createHash } from 'node:crypto';
import sharp from 'sharp';

const options = { limitInputPixels: 50_000_000, failOn: 'error' };
const ist = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export async function validPickupImage(bytes, mime) {
  try {
    const image = sharp(bytes, options);
    const meta = await image.metadata();
    if ('image/' + meta.format !== mime || meta.pages > 1) return false;
    // Decode before accepting an immutable evidence record, not just its header.
    await image.resize({ width: 32, height: 32, fit: 'inside' }).toBuffer();
    return true;
  } catch {
    return false;
  }
}

export function matchesOriginal(bytes, record) {
  return bytes.length === Number(record.byte_size) &&
    createHash('sha256').update(bytes).digest('hex') === record.sha256;
}

export function pickupCaption(pickupId, record) {
  const clientId = Number(record.client_user_id);
  const coords = [record.gps_lat, record.gps_lng, record.gps_accuracy_m];
  if (![pickupId, clientId].every(n => Number.isSafeInteger(n) && n > 0) ||
      !record.gps_captured_at || coords.some(v => v == null || !Number.isFinite(Number(v)))) {
    throw new TypeError('Missing collection details');
  }
  const [lat, lng, accuracy] = coords.map(Number);
  return [
    `SWM    /    Pickup #${pickupId}    /    Client #${clientId}`,
    `GPS fix    ${lat.toFixed(6)}, ${lng.toFixed(6)}    ±${accuracy.toFixed(1)} m`,
    `${ist.format(new Date(record.gps_captured_at))} IST    /    Driver-reported location`,
  ];
}

export async function stampedPickupPhoto(bytes, pickupId, record) {
  const lines = pickupCaption(pickupId, record);
  const { data, info } = await sharp(bytes, options).rotate()
    .resize({ width: 1440, height: 1600, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const width = Math.max(960, info.width);
  const caption = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="138">
    <rect width="100%" height="100%" fill="#12352f"/>
    <g font-family="sans-serif" font-size="23" fill="white">
      <text x="24" y="36" font-weight="bold">${lines[0]}</text>
      <text x="24" y="78">${lines[1]}</text>
      <text x="24" y="115" font-size="21" fill="#d2e5dc">${lines[2]}</text>
    </g></svg>`);
  return sharp({ create: { width, height: info.height + 138, channels: 3, background: '#142321' } })
    .composite([
      { input: data, raw: { width: info.width, height: info.height, channels: info.channels }, top: 0, left: Math.floor((width - info.width) / 2) },
      { input: caption, top: info.height, left: 0 },
    ]).jpeg({ quality: 90 }).toBuffer();
}
