import { createHash } from 'node:crypto';

export const uuidFrom = (text: string) => {
  const hash = createHash('sha256').update(text).digest();

  hash[6] = (hash.readUInt8(6) & 0x0f) | 0x40;
  hash[8] = (hash.readUInt8(8) & 0x3f) | 0x80;

  const id = hash.subarray(0, 16).toString('hex');

  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
};

export const stableKey = (prefix: string, parts: readonly string[]) =>
  `${prefix}-${uuidFrom(JSON.stringify(parts))}`;
