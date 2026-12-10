import { randomUUID } from 'node:crypto';
import { removePrivateObject, savePrivateObject, readPrivateObject } from './private-objects.js';

export async function savePrivatePhoto(buffer, extension) {
  const key = `${randomUUID()}.${extension}`;
  const mime = ({ jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[extension];
  if (!mime) throw new TypeError('Unsupported private photo extension.');
  await savePrivateObject(buffer, key, mime);
  return key;
}

export async function readPrivatePhoto(key) {
  return readPrivateObject(key);
}

export async function removePrivatePhoto(key) {
  return removePrivateObject(key);
}
