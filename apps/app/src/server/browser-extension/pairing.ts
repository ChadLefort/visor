import { randomBytes, randomUUID } from 'node:crypto';

import {
  decodeExtensionCode,
  encodeExtensionCode,
  EXTENSION_LIMITS,
  ExtensionCapabilitySchema,
  ExtensionClientOriginSchema,
  ExtensionOriginSchema,
} from '@visor/shared/browser-extension';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { hashKey } from '@/server/auth/key-hash';
import {
  createPairingAttempts,
  liveCodes,
  MAX_PAIRING_CODES,
  PairingCodesSchema,
  PairingDigestSchema,
  pairingRow,
  PairingTimestampSchema,
  spendCode,
} from '@/server/auth/pairing-codes';
import type { SecretRow } from '@/server/database/secret-rows';
import { serialize } from '@/server/runtime/serialize';

const CODE_TTL = 5 * 60_000;

const StoredPairingSchema = z.strictObject({
  id: z.uuid(),
  extensionId: z
    .string()
    .length(32)
    .regex(/^[a-p]{32}$/),
  tokenHash: PairingDigestSchema,
  createdAt: PairingTimestampSchema,
  revokedAt: PairingTimestampSchema.nullable(),
});

const StateSchema = z
  .strictObject({
    version: z.literal(1),
    origin: ExtensionOriginSchema,
    codes: PairingCodesSchema,
    pairings: z.array(StoredPairingSchema).max(EXTENSION_LIMITS.pairings),
  })
  .refine(
    (state) =>
      new Set(state.codes.map((code) => code.hash)).size === state.codes.length &&
      new Set(state.pairings.map((pairing) => pairing.id)).size === state.pairings.length &&
      new Set(state.pairings.map((pairing) => pairing.tokenHash)).size === state.pairings.length &&
      state.pairings.every(
        (pairing) => pairing.revokedAt === null || pairing.revokedAt >= pairing.createdAt,
      ),
  );

type State = z.infer<typeof StateSchema>;

const unavailable = () =>
  new WorkflowControlError('unavailable', 'Extension pairing is unavailable.');

const decodedCode = (code: string) => {
  try {
    return decodeExtensionCode(code);
  } catch {
    return undefined;
  }
};

// A new pairing past the limit takes a revoked one's place; with none revoked, there's no room.
const makeRoom = (pairings: State['pairings']) => {
  if (pairings.length < EXTENSION_LIMITS.pairings) return;

  const revokedIndex = pairings.findIndex((pairing) => pairing.revokedAt !== null);

  if (revokedIndex < 0) throw unavailable();

  pairings.splice(revokedIndex, 1);
};

const createRedemption = ({
  origin,
  now,
  read,
  write,
}: {
  origin: string;
  now: () => number;
  read: () => Promise<State>;
  write: (state: State) => Promise<void>;
}) => {
  const attempts = createPairingAttempts({
    now,
    invalid: () =>
      new WorkflowControlError('invalid-request', 'The connection code is invalid or expired.'),
    limited: unavailable,
  });

  const invalidCode = attempts.refuse;

  return async (code: string, extensionOrigin: string) => {
    const time = now();

    attempts.check(time);

    if (!z.safeParse(ExtensionClientOriginSchema, extensionOrigin).success || code.length > 8192)
      return invalidCode();

    const decoded = decodedCode(code);

    if (!decoded || decoded.origin !== origin) return invalidCode();

    const state = await read();
    // Expiry is checked again after the read, which can take a while.
    const codes = spendCode(state.codes, decoded.claim, now());

    if (!codes) return invalidCode();

    makeRoom(state.pairings);

    const id = randomUUID();
    const token = randomBytes(32).toString('base64url');

    state.codes = codes;
    state.pairings.push({
      id,
      tokenHash: hashKey(token),
      extensionId: extensionOrigin.slice('chrome-extension://'.length),
      createdAt: time,
      revokedAt: null,
    });
    await write(state);

    return { id, token, origin };
  };
};

export const createExtensionPairings = (row: SecretRow, origin: string, now = Date.now) => {
  const secureOrigin = z.safeParse(ExtensionOriginSchema, origin).success;

  const requireSecureOrigin = () => {
    if (!secureOrigin)
      throw new WorkflowControlError(
        'invalid-request',
        'Browser extension pairing requires an HTTPS Visor origin or HTTP on loopback. Configure PUBLIC_ORIGIN with a secure address before pairing.',
      );
  };

  const key = `extension-pairings:${randomUUID()}`;
  const serial = <T>(operation: () => Promise<T>) => serialize(key, operation);
  const stored = pairingRow(row, unavailable);

  const read = async (): Promise<State> => {
    const value = await stored.read();

    if (value === undefined) {
      return { version: 1, origin, codes: [], pairings: [] };
    }

    const result = StateSchema.safeParse(value);

    if (!result.success || result.data.origin !== origin) {
      throw unavailable();
    }

    return result.data;
  };

  const write = (state: State) => stored.write(state);

  const redeem = createRedemption({ origin, now, read, write });

  return {
    create: (): Promise<{ code: string; expiresAt: number }> =>
      serial(async () => {
        requireSecureOrigin();

        const state = await read();
        const time = now();

        state.codes = liveCodes(state.codes, time);

        if (state.codes.length >= MAX_PAIRING_CODES) throw unavailable();

        const secret = randomBytes(32).toString('base64url');
        const expiresAt = time + CODE_TTL;
        const code = encodeExtensionCode({ origin, claim: secret });

        state.codes.push({ hash: hashKey(secret), expiresAt });
        await write(state);

        return { code, expiresAt };
      }),
    redeem: (code: string, extensionOrigin: string) =>
      serial(() => {
        requireSecureOrigin();

        return redeem(code, extensionOrigin);
      }),
    list: (): Promise<{
      pairings: { id: string; extensionId: string; createdAt: number; revokedAt: number | null }[];
    }> =>
      serial(async () => {
        const state = await read();

        return {
          pairings: state.pairings.map(({ id, extensionId, createdAt, revokedAt }) => ({
            id,
            extensionId,
            createdAt,
            revokedAt,
          })),
        };
      }),
    revoke: (id: string): Promise<void> =>
      serial(async () => {
        const state = await read();
        const pairing = state.pairings.find((entry) => entry.id === id);

        if (!pairing || pairing.revokedAt !== null) return;

        pairing.revokedAt = now();
        await write(state);
      }),
    authorize: (token: string, extensionOrigin: string): Promise<string | undefined> =>
      serial(async () => {
        if (
          !secureOrigin ||
          !z.safeParse(ExtensionCapabilitySchema.shape.token, token).success ||
          !z.safeParse(ExtensionClientOriginSchema, extensionOrigin).success
        )
          return undefined;

        const state = await read();
        const tokenHash = hashKey(token);

        return state.pairings.find(
          (pairing) =>
            pairing.tokenHash === tokenHash &&
            pairing.revokedAt === null &&
            `chrome-extension://${pairing.extensionId}` === extensionOrigin,
        )?.id;
      }),
    active: (id: string, extensionOrigin: string): Promise<boolean> =>
      serial(async () => {
        if (!secureOrigin || !z.safeParse(ExtensionClientOriginSchema, extensionOrigin).success)
          return false;

        const state = await read();

        return state.pairings.some(
          (pairing) =>
            pairing.id === id &&
            pairing.revokedAt === null &&
            `chrome-extension://${pairing.extensionId}` === extensionOrigin,
        );
      }),
  };
};
