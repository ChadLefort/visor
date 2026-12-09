import * as z from 'zod';

import { hashKey } from '~/server/auth/key-hash';
import type { SecretRow } from '~/server/database/secret-rows';
import { createKeyedRateLimit } from '~/server/runtime/rate-limit';

export const MAX_PAIRING_CODES = 4;

const MAX_INVALID_ATTEMPTS = 30;

export const PairingDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);

export const PairingTimestampSchema = z.number().int().nonnegative();

export const PairingCodesSchema = z
  .array(z.strictObject({ hash: PairingDigestSchema, expiresAt: PairingTimestampSchema }))
  .max(MAX_PAIRING_CODES);

type PairingCodes = z.infer<typeof PairingCodesSchema>;

export const liveCodes = (codes: PairingCodes, time: number) =>
  codes.filter((entry) => entry.expiresAt > time);

export const spendCode = (codes: PairingCodes, secret: string, time: number) => {
  const hash = hashKey(secret);
  const pending = codes.find((entry) => entry.hash === hash);

  if (!pending || pending.expiresAt <= time) return undefined;

  return liveCodes(codes, time).filter((entry) => entry.hash !== hash);
};

const REDEEM = 'redeem';

export const createPairingAttempts = ({
  now,
  invalid,
  limited,
}: {
  now: () => number;
  invalid: () => Error;
  limited: () => Error;
}) => {
  const refusals = createKeyedRateLimit({ limit: MAX_INVALID_ATTEMPTS, now });

  return {
    check: () => {
      if (refusals.full(REDEEM)) throw limited();
    },
    refuse: (): never => {
      refusals.take(REDEEM);
      throw invalid();
    },
  };
};

export const pairingRow = (row: SecretRow, unavailable: () => Error) => ({
  read: async () => {
    try {
      return await row.read();
    } catch {
      throw unavailable();
    }
  },
  write: async (value: unknown) => {
    try {
      await row.write(value);
    } catch {
      throw unavailable();
    }
  },
});
