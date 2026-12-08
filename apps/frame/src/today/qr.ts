import { encode } from 'uqr';

// oxlint-disable-next-line visor/comments -- why level M, the QR byte limit and the native twin
/**
 * Level M survives a photo taken at an angle or in glare without making the code much denser, and
 * version 40 holds at most 2,331 bytes. The native frame's `logic/Qr.kt` is tested against the same
 * `qr-cases.ts`.
 */

export type QrCode = { version: number; mask: number; size: number; dark: boolean[] };

export const QUIET_ZONE = 4;

const MOST_BYTES = 2331;

export const encodeQr = (text: string): QrCode | undefined => {
  // oxlint-disable-next-line visor/comments -- TextEncoder and uqr input behavior
  // TextEncoder writes a lone surrogate as U+FFFD, as the native frame does. uqr takes bytes only as
  // a plain array, and would choose numeric or alphanumeric mode for a string.
  const bytes = Array.from(new TextEncoder().encode(text));

  if (bytes.length > MOST_BYTES) return undefined;

  const { version, maskPattern, size, data } = encode(bytes, { ecc: 'M', border: 0 });

  return { version, mask: maskPattern, size, dark: data.flat() };
};

let last: { text: string; code: QrCode | undefined } | undefined;

export const qrFor = (text: string) => {
  if (last?.text !== text) last = { text, code: encodeQr(text) };

  return last.code;
};
