import bcrypt from 'bcryptjs';

export const BCRYPT_COST = 12;
const DUMMY_BCRYPT_HASH = '$2b$12$H5Lyn/obmb4Hm/iNYyoymOcOLj6DE179dfLGlN/GAOoNyEIB9lrJW';

export async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(storedHash)) return false;
  const compatibleHash = storedHash.startsWith('$2y$') ? `$2b$${storedHash.slice(4)}` : storedHash;
  try { return await bcrypt.compare(password, compatibleHash); }
  catch { return false; }
}

export async function performDummyPasswordCheck(password) {
  await verifyPassword(password, DUMMY_BCRYPT_HASH);
}

export function passwordNeedsRehash(storedHash) {
  const match = typeof storedHash === 'string' && /^\$2[aby]\$(\d{2})\$/.exec(storedHash);
  return !match || storedHash.startsWith('$2y$') || Number(match[1]) < BCRYPT_COST;
}
