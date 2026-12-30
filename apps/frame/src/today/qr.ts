import { encode } from 'uqr';

// oxlint-disable-next-line visor/comments -- level M survives an angle or glare without a much denser code, version 40 holds 2,331 bytes, and the native logic/Qr.kt draws the same codes

export type QrCode = { version: number; mask: number; size: number; dark: boolean[] };

export const QUIET_ZONE = 4;

const MOST_BYTES = 2331;

export const encodeQr = (text: string): QrCode | undefined => {
  // oxlint-disable-next-line visor/comments -- TextEncoder writes a lone surrogate as U+FFFD, as the native frame does; uqr takes bytes only as an array and picks other modes for a string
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
