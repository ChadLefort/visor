import { createHash } from 'node:crypto';

// oxlint-disable-next-line visor/comments
// The chat UUID shape newChatKey makes, derived from what names the request, so asking again
// admits the chat already started instead of a second one.
export const chatKeyFor = (parts: readonly string[]) => {
  const hash = createHash('sha256').update(JSON.stringify(parts)).digest();

  hash[6] = (hash.readUInt8(6) & 0x0f) | 0x40;
  hash[8] = (hash.readUInt8(8) & 0x3f) | 0x80;

  const id = hash.subarray(0, 16).toString('hex');

  return `chat-${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
};
