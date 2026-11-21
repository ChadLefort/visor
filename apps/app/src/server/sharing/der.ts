/**
 * The little DER that certificates need: enough to write a certificate authority and the
 * certificates it issues, and to read back the parts of one that issuing needs.
 */

const length = (size: number) => {
  if (size < 0x80) return [size];

  const bytes: number[] = [];

  for (let rest = size; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256);

  return [0x80 | bytes.length, ...bytes];
};

const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;

  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }

  return out;
};

const tlv = (tag: number, ...content: Uint8Array[]) => {
  const body = join(content);

  return join([Uint8Array.of(tag, ...length(body.length)), body]);
};

export const sequence = (...items: Uint8Array[]) => tlv(0x30, ...items);

export const set = (...items: Uint8Array[]) => tlv(0x31, ...items);

/** A non-negative integer from its big-endian bytes. */
export const integer = (bytes: Uint8Array) => {
  let start = 0;

  while (start < bytes.length - 1 && bytes[start] === 0) start++;

  const trimmed = bytes.subarray(start);

  return tlv(0x02, (trimmed[0] ?? 0) & 0x80 ? join([Uint8Array.of(0), trimmed]) : trimmed);
};

export const smallInteger = (value: number) => integer(Uint8Array.of(value));

export const boolean = (value: boolean) => tlv(0x01, Uint8Array.of(value ? 0xff : 0));

export const oid = (dotted: string) => {
  const [first = 0, second = 0, ...rest] = dotted.split('.').map(Number);
  const bytes = [first * 40 + second];

  for (const arc of rest) {
    const chunk = [arc & 0x7f];

    for (let value = Math.floor(arc / 128); value > 0; value = Math.floor(value / 128))
      chunk.unshift((value & 0x7f) | 0x80);

    bytes.push(...chunk);
  }

  return tlv(0x06, Uint8Array.from(bytes));
};

export const utf8String = (text: string) => tlv(0x0c, new TextEncoder().encode(text));

export const octetString = (bytes: Uint8Array) => tlv(0x04, bytes);

/** A bit string whose bytes are all used, like a signature or a public key. */
export const bitString = (bytes: Uint8Array, unusedBits = 0) =>
  tlv(0x03, Uint8Array.of(unusedBits), bytes);

/** A context-specific tag around DER that's already whole: `[n] EXPLICIT`, or a constructed IMPLICIT. */
export const context = (tag: number, ...content: Uint8Array[]) => tlv(0xa0 | tag, ...content);

/** A primitive `[n] IMPLICIT` value, like a dNSName or an iPAddress. */
export const contextPrimitive = (tag: number, bytes: Uint8Array) => tlv(0x80 | tag, bytes);

const two = (value: number) => String(value).padStart(2, '0');

/** UTCTime through 2049, GeneralizedTime after, as RFC 5280 asks. */
export const time = (date: Date) => {
  const year = date.getUTCFullYear();

  const rest = `${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}${two(date.getUTCHours())}${two(
    date.getUTCMinutes(),
  )}${two(date.getUTCSeconds())}Z`;

  return year < 2050
    ? tlv(0x17, new TextEncoder().encode(`${two(year % 100)}${rest}`))
    : tlv(0x18, new TextEncoder().encode(`${year}${rest}`));
};

export type Node = { tag: number; whole: Uint8Array; body: Uint8Array };

/** The values one after another in `bytes`, each with its tag, its whole encoding and its body. */
export const children = (bytes: Uint8Array): Node[] => {
  const nodes: Node[] = [];
  let at = 0;

  while (at < bytes.length) {
    const tag = bytes[at] ?? 0;
    let size = bytes[at + 1] ?? 0;
    let header = 2;

    if (size & 0x80) {
      const count = size & 0x7f;

      if (count === 0 || count > 4) throw new Error('Unsupported DER length.');

      size = 0;

      for (let index = 0; index < count; index++) size = size * 256 + (bytes[at + 2 + index] ?? 0);

      header += count;
    }

    if (at + header + size > bytes.length) throw new Error('Truncated DER.');

    nodes.push({
      tag,
      whole: bytes.subarray(at, at + header + size),
      body: bytes.subarray(at + header, at + header + size),
    });
    at += header + size;
  }

  return nodes;
};
