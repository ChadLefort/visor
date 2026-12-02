import { RELAY_CREDENTIAL } from '@visor/shared/push';
import type { ApnsEnvironment } from '@visor/shared/push';

const CHALLENGE_LIFETIME_S = 5 * 60;

const encoder = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';

  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};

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

export const createChallenge = async (secret: string, now: number) => {
  const stamp = new Uint8Array(8);

  new DataView(stamp.buffer).setBigUint64(0, BigInt(Math.floor(now / 1000)));

  const random = crypto.getRandomValues(new Uint8Array(16));

  return toBase64Url(joined(stamp, random, await challengeMac(secret, stamp, random)));
};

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

// oxlint-disable-next-line visor/comments
// Phones that registered before credentials expired keep theirs until then, and attest again after
// the relay refuses it, as the app always has.
export const LEGACY_CREDENTIALS_UNTIL = Date.parse('2027-03-01T00:00:00Z');

const STAMP_BYTES = 4;
// oxlint-disable-next-line visor/comments
// Old servers take a credential only as 32 bytes, so the stamp shortens the MAC to fit.
const CREDENTIAL_BYTES = 32;

const legacyText = (token: string, environment: ApnsEnvironment) =>
  encoder.encode(`credential${token}${environment}`);

const stampedMac = async (
  secret: string,
  stamp: Uint8Array,
  token: string,
  environment: ApnsEnvironment,
) =>
  (
    await mac(secret, encoder.encode('credential-issued'), stamp, legacyText(token, environment))
  ).subarray(0, CREDENTIAL_BYTES - STAMP_BYTES);

export const credentialFor = async (
  secret: string,
  token: string,
  environment: ApnsEnvironment,
  now: number,
) => {
  const stamp = new Uint8Array(STAMP_BYTES);

  new DataView(stamp.buffer).setUint32(0, Math.floor(now / 1000));

  return toBase64Url(joined(stamp, await stampedMac(secret, stamp, token, environment)));
};

const legacyIsValid = async (
  secret: string,
  bytes: Uint8Array<ArrayBuffer>,
  token: string,
  environment: ApnsEnvironment,
  now: number,
) =>
  now < LEGACY_CREDENTIALS_UNTIL &&
  crypto.subtle.verify('HMAC', await keyOf(secret), bytes, legacyText(token, environment));

export const credentialIsValid = async (
  secret: string,
  credential: string,
  token: string,
  environment: ApnsEnvironment,
  now: number,
) => {
  const bytes = fromBase64(credential);

  if (bytes.length !== CREDENTIAL_BYTES) return false;

  const stamp = bytes.subarray(0, STAMP_BYTES);
  const age = Math.floor(now / 1000) - new DataView(bytes.buffer).getUint32(0);

  if (
    age >= 0 &&
    age <= RELAY_CREDENTIAL.lifetimeS &&
    sameBytes(await stampedMac(secret, stamp, token, environment), bytes.subarray(STAMP_BYTES))
  ) {
    return true;
  }

  return legacyIsValid(secret, bytes, token, environment, now);
};
