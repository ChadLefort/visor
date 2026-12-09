import { RELAY_CREDENTIAL, relayCredentialIssuedAt } from '@visor/shared/notifications/push';
import type { ApnsEnvironment } from '@visor/shared/notifications/push';

const CHALLENGE_LIFETIME_S = 5 * 60;

const encoder = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array) =>
  bytes.toBase64({ alphabet: 'base64url', omitPadding: true });

const fromBase64Url = (text: string) => Uint8Array.fromBase64(text, { alphabet: 'base64url' });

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

export const mac = async (secret: string, ...parts: Uint8Array[]) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await keyOf(secret), joined(...parts)));

// Web Crypto verifies only a whole HMAC, and a challenge carries half of one.
export const sameBytes = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length &&
  left.reduce((difference, byte, index) => difference | (byte ^ (right[index] ?? 0)), 0) === 0;

export const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

const challengeMac = async (secret: string, stamp: Uint8Array, random: Uint8Array) =>
  (await mac(secret, encoder.encode('challenge'), stamp, random)).subarray(0, 16);

export const createChallenge = async (secret: string, now: number) => {
  const stamp = new Uint8Array(8);

  new DataView(stamp.buffer).setBigUint64(0, BigInt(Math.floor(now / 1000)));

  const random = crypto.getRandomValues(new Uint8Array(16));

  return toBase64Url(joined(stamp, random, await challengeMac(secret, stamp, random)));
};

export const challengeIsFresh = async (secret: string, challenge: string, now: number) => {
  const bytes = fromBase64Url(challenge);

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

const stampedMac = async (
  secret: string,
  stamp: Uint8Array,
  token: string,
  environment: ApnsEnvironment,
) =>
  (
    await mac(
      secret,
      encoder.encode('credential-issued'),
      stamp,
      credentialText(token, environment),
    )
  ).subarray(0, RELAY_CREDENTIAL.bytes - RELAY_CREDENTIAL.stampBytes);

export const credentialFor = async (
  secret: string,
  token: string,
  environment: ApnsEnvironment,
  now: number,
) => {
  const stamp = new Uint8Array(RELAY_CREDENTIAL.stampBytes);

  new DataView(stamp.buffer).setUint32(0, Math.floor(now / 1000));

  return toBase64Url(joined(stamp, await stampedMac(secret, stamp, token, environment)));
};

export const credentialIsValid = async (
  secret: string,
  credential: string,
  token: string,
  environment: ApnsEnvironment,
  now: number,
) => {
  const bytes = fromBase64Url(credential);

  if (bytes.length !== RELAY_CREDENTIAL.bytes) return false;

  const stamp = bytes.subarray(0, RELAY_CREDENTIAL.stampBytes);
  const age = Math.floor(now / 1000) - relayCredentialIssuedAt(credential);

  return (
    age >= 0 &&
    age <= RELAY_CREDENTIAL.lifetimeS &&
    sameBytes(
      await stampedMac(secret, stamp, token, environment),
      bytes.subarray(RELAY_CREDENTIAL.stampBytes),
    )
  );
};
