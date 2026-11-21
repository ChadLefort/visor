import { randomBytes } from 'node:crypto';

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
});

export type Prefs = z.infer<typeof PrefsSchema>;

/** How the owner set up sharing, kept in the profile's secrets beside Visor's certificates. */
export const createPrefs = (row: SecretRow) => {
  // A missing or unreadable id gets a new one; the owner's choices beside it are kept.
  const read = async (): Promise<Prefs> => {
    const saved = await row.read();
    const parsed = PrefsSchema.safeParse(saved);

    if (parsed.success) return parsed.data;

    const kept = typeof saved === 'object' && saved !== null ? saved : {};
    const made = PrefsSchema.parse({ phones: 0, ...kept, id: randomBytes(8).toString('hex') });

    await row.write(made);

    return made;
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
