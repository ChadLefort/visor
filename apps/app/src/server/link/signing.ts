import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
} from 'node:crypto';

import {
  LINK_INSTANCE_HEADER,
  LINK_NONCE_HEADER,
  LINK_SIGNATURE_HEADER,
  LINK_TIMESTAMP_HEADER,
} from '@visor/shared/link';
import * as z from 'zod';

/** An instance's Ed25519 pair: the raw 32 bytes of each half in base64url. */
export type SigningKeys = { publicKey: string; privateKey: string };

const KEY = /^[\w-]{43}$/;
const SIGNATURE = /^[\w-]{86}$/;
const NONCE = /^[0-9a-f]{32}$/;

export const PublicKeySchema = z.string().regex(KEY);
export const SignatureSchema = z.string().regex(SIGNATURE);

export const SigningKeysSchema = z.object({
  publicKey: PublicKeySchema,
  privateKey: PublicKeySchema,
});

export const newSigningKeys = (): SigningKeys => {
  const { x, d } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });

  if (!x || !d) throw new Error('This system made no Ed25519 key.');

  return { publicKey: x, privateKey: d };
};

export const signText = ({ publicKey, privateKey }: SigningKeys, text: string) =>
  sign(
    null,
    Buffer.from(text),
    createPrivateKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: publicKey, d: privateKey },
      format: 'jwk',
    }),
  ).toString('base64url');

export const textSigned = (publicKey: string, text: string, signature: string) => {
  try {
    return verify(
      null,
      Buffer.from(text),
      createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: publicKey }, format: 'jwk' }),
      Buffer.from(signature, 'base64url'),
    );
  } catch {
    return false;
  }
};

const CALL_SKEW_MS = 60_000;

// Must be at least 2 * CALL_SKEW_MS so a nonce cannot expire while its timestamp is still accepted.
const NONCE_MS = 120_000;

// Fail closed past the cap instead of evicting unexpired nonces early.
const MAX_NONCES = 50_000;

type SignedCall = {
  method: string;
  origin: string;
  path: string;
  body: Uint8Array | string;
};

const callText = ({ method, origin, path, body }: SignedCall, timestamp: string, nonce: string) =>
  [
    'visor-link-sig-2',
    method.toUpperCase(),
    origin,
    path,
    timestamp,
    nonce,
    createHash('sha256').update(body).digest('hex'),
  ].join('\n');

export const signedHeaders = (
  signer: { self: string; signing: SigningKeys },
  call: SignedCall,
  now: number,
) => {
  const timestamp = String(Math.trunc(now));
  const nonce = randomBytes(16).toString('hex');

  return {
    [LINK_INSTANCE_HEADER]: signer.self,
    [LINK_TIMESTAMP_HEADER]: timestamp,
    [LINK_NONCE_HEADER]: nonce,
    [LINK_SIGNATURE_HEADER]: signText(signer.signing, callText(call, timestamp, nonce)),
  };
};

export const callClaim = (headers: Headers, now: number) => {
  const url = headers.get(LINK_INSTANCE_HEADER);
  const timestamp = headers.get(LINK_TIMESTAMP_HEADER) ?? '';
  const nonce = headers.get(LINK_NONCE_HEADER) ?? '';
  const signature = headers.get(LINK_SIGNATURE_HEADER) ?? '';

  return url &&
    /^\d{1,15}$/.test(timestamp) &&
    Math.abs(now - Number(timestamp)) <= CALL_SKEW_MS &&
    NONCE.test(nonce) &&
    SIGNATURE.test(signature)
    ? { url, timestamp, nonce, signature }
    : undefined;
};

type CallClaim = NonNullable<ReturnType<typeof callClaim>>;

export const callSigned = (publicKey: string, claim: CallClaim, call: SignedCall) =>
  textSigned(publicKey, callText(call, claim.timestamp, claim.nonce), claim.signature);

export const createNonces = (now: () => number) => {
  const seen = new Map<string, number>();

  return {
    take: (url: string, nonce: string) => {
      const time = now();

      for (const [key, at] of seen) {
        if (time - at <= NONCE_MS) break;

        seen.delete(key);
      }

      const key = `${url} ${nonce}`;

      if (seen.has(key) || seen.size >= MAX_NONCES) return false;

      seen.set(key, time);

      return true;
    },
  };
};
