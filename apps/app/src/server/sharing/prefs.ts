import { randomBytes } from 'node:crypto';

import { PEM_MAX } from '@visor/shared/certificates';
import { SHORT_NAME } from '@visor/shared/network-names';
import * as z from 'zod';

import type { SecretRow } from '@/server/database/secret-rows';

const PrefsSchema = z.object({
  /** Tells this instance apart from others on the network, whatever they're called. */
  id: z.string().regex(/^[0-9a-f]{16}$/),
  /** Unset until the owner first chooses, so a profile with its own certificate shares as before. */
  enabled: z.boolean().optional().catch(undefined),
  name: z.string().regex(SHORT_NAME).optional().catch(undefined),
  ownAddress: z.string().optional().catch(undefined),
  phones: z.number().int().nonnegative().catch(0),
  /** The SHA-256 of the authority this Mac's login keychain was asked to trust. */
  macTrusted: z.string().optional().catch(undefined),
  /** Every authority put in this Mac's keychain and not yet taken out, so each one can be. */
  macAuthorities: z.array(z.string().max(PEM_MAX)).max(16).catch([]),
  /** The SHA-256 of a changed group authority the owner confirmed. */
  confirmedAuthority: z.string().optional().catch(undefined),
});

export type Prefs = z.infer<typeof PrefsSchema>;

/** How the owner set up sharing, kept in the profile's secrets beside Visor's certificates. */
export const createPrefs = (row: SecretRow) => {
  // Reads that find nothing at once share one new id, rather than each saving its own.
  let making: Promise<Prefs> | undefined;

  const make = async (saved: unknown) => {
    const kept = typeof saved === 'object' && saved !== null ? saved : {};

    const made = PrefsSchema.parse({
      phones: 0,
      macAuthorities: [],
      ...kept,
      id: randomBytes(8).toString('hex'),
    });

    await row.write(made);

    return made;
  };

  const read = async (): Promise<Prefs> => {
    const saved = await row.read();
    const parsed = PrefsSchema.safeParse(saved);

    if (parsed.success) return parsed.data;

    making ??= make(saved).finally(() => {
      making = undefined;
    });

    return making;
  };

  return {
    read,
    save: async (patch: Partial<Prefs>) => {
      const next = { ...(await read()), ...patch };

      await row.write(next);

      return next;
    },
  };
};
