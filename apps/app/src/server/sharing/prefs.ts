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

/** Runs one piece of work at a time, in the order asked, whether the last one failed or not. */
export const createSerial = () => {
  let running: Promise<unknown> = Promise.resolve();

  return <T>(work: () => Promise<T>) => {
    const next = running.then(work);

    running = next.catch(() => undefined);

    return next;
  };
};

/** How the owner set up sharing, kept in the profile's secrets beside Visor's certificates. */
export const createPrefs = (row: SecretRow) => {
  const read = async (): Promise<Prefs> => {
    const parsed = PrefsSchema.safeParse(await row.read());

    if (parsed.success) return parsed.data;

    const made = { id: randomBytes(8).toString('hex'), phones: 0 };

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
