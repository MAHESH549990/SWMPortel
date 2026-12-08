const signatures = [
  { mime: 'image/jpeg', extension: 'jpg', test: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  { mime: 'image/png', extension: 'png', test: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', extension: 'webp', test: (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
];

export function detectPrivateImage(buffer, declaredMime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const detected = signatures.find((signature) => signature.test(buffer));
  if (!detected || detected.mime !== declaredMime) return null;
  return detected;
}
