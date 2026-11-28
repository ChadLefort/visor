import * as z from 'zod';

import { hashKey } from '~/server/auth/key-hash';
import type { SecretRow } from '~/server/database/secret-rows';

/** How many unused codes a pairing record keeps at once. */
export const MAX_PAIRING_CODES = 4;

const ATTEMPT_WINDOW = 60_000;
const MAX_INVALID_ATTEMPTS = 30;

export const PairingDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);

export const PairingTimestampSchema = z.number().int().nonnegative();

/** One-time codes as their hashes, for a pairing record to keep. */
export const PairingCodesSchema = z
  .array(z.strictObject({ hash: PairingDigestSchema, expiresAt: PairingTimestampSchema }))
  .max(MAX_PAIRING_CODES);

type PairingCodes = z.infer<typeof PairingCodesSchema>;

/** The codes still unexpired at `time`. */
export const liveCodes = (codes: PairingCodes, time: number) =>
  codes.filter((entry) => entry.expiresAt > time);

/** The codes left once `secret`'s is spent, or undefined when it's unknown or expired. */
export const spendCode = (codes: PairingCodes, secret: string, time: number) => {
  const hash = hashKey(secret);
  const pending = codes.find((entry) => entry.hash === hash);

  if (!pending || pending.expiresAt <= time) return undefined;

  return liveCodes(codes, time).filter((entry) => entry.hash !== hash);
};

/** Wrong codes count for a fixed minute; past the limit every attempt waits for the next one. */
export const createPairingAttempts = ({
  now,
  invalid,
  limited,
}: {
  now: () => number;
  invalid: () => Error;
  limited: () => Error;
}) => {
  let windowStartedAt = now();
  let refused = 0;

  return {
    check: (time: number) => {
      if (time >= windowStartedAt + ATTEMPT_WINDOW) {
        windowStartedAt = time;
        refused = 0;
      }

      if (refused >= MAX_INVALID_ATTEMPTS) throw limited();
    },
    refuse: (): never => {
      refused++;
      throw invalid();
    },
  };
};

/** A pairing record's row, any storage failure reported as `unavailable`. */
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
