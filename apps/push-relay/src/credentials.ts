import type { ApnsEnvironment } from '@visor/shared/push';

const CHALLENGE_LIFETIME_S = 5 * 60;

const encoder = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';

  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};

/** Bytes from base64 or base64url, padded or not. */
export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));

  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);

  return bytes;
};

const joined = (...parts: Uint8Array[]) => {
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }

  return bytes;
};

const keyOf = (secret: string) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);

const mac = async (secret: string, ...parts: Uint8Array[]) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await keyOf(secret), joined(...parts)));

// Web Crypto verifies only a whole HMAC, and a challenge carries half of one.
const sameBytes = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length &&
  left.reduce((difference, byte, index) => difference | (byte ^ (right[index] ?? 0)), 0) === 0;

const challengeMac = async (secret: string, stamp: Uint8Array, random: Uint8Array) =>
  (await mac(secret, encoder.encode('challenge'), stamp, random)).subarray(0, 16);

/**
 * A challenge the phone attests its key over: when it was made, in big-endian seconds, 16 random
 * bytes and the first half of an HMAC over both. The relay keeps nothing; the HMAC is its memory.
 */
export const createChallenge = async (secret: string, now: number) => {
  const stamp = new Uint8Array(8);

  new DataView(stamp.buffer).setBigUint64(0, BigInt(Math.floor(now / 1000)));

  const random = crypto.getRandomValues(new Uint8Array(16));

  return toBase64Url(joined(stamp, random, await challengeMac(secret, stamp, random)));
};

/** Whether this relay made the challenge, in the last five minutes. */
export const challengeIsFresh = async (secret: string, challenge: string, now: number) => {
  const bytes = fromBase64(challenge);

  if (bytes.length !== 40) return false;

  const stamp = bytes.subarray(0, 8);
  const age = Math.floor(now / 1000) - Number(new DataView(bytes.buffer).getBigUint64(0));

  return (
    age >= 0 &&
    age <= CHALLENGE_LIFETIME_S &&
    sameBytes(await challengeMac(secret, stamp, bytes.subarray(8, 24)), bytes.subarray(24))
  );
};

const credentialText = (token: string, environment: ApnsEnvironment) =>
  encoder.encode(`credential${token}${environment}`);

/** What a phone that proved itself carries for its device token, in lowercase hex. */
export const credentialFor = async (secret: string, token: string, environment: ApnsEnvironment) =>
  toBase64Url(await mac(secret, credentialText(token, environment)));

export const credentialIsValid = async (
  secret: string,
  credential: string,
  token: string,
  environment: ApnsEnvironment,
) =>
  crypto.subtle.verify(
    'HMAC',
    await keyOf(secret),
    fromBase64(credential),
    credentialText(token, environment),
  );
