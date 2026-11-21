import { X509Certificate } from 'node:crypto';

import * as z from 'zod';

import type { SecretRow } from '@/server/database/secret-rows';
import {
  createAuthority,
  issueOwnLeaf,
  type KeyedCertificate,
  leafServes,
  type ServerCertificate,
} from '@/server/local-backend/sharing/authority';

const KeyedSchema = z.object({ certificate: z.string(), privateKey: z.string() });

const StoredSchema = z.object({
  authority: KeyedSchema,
  leaf: KeyedSchema.extend({ hostname: z.string() }).optional().catch(undefined),
});

type Stored = z.infer<typeof StoredSchema>;

/** The authority's certificate as phones and keychains take it, with its SHA-256 to show and pin. */
const publicAuthority = (certificate: string) => ({
  certificate,
  fingerprint: new X509Certificate(certificate).fingerprint256,
  der: new Uint8Array(new X509Certificate(certificate).raw),
});

/**
 * Visor's own certificate authority and the certificate this server holds from it, kept in the
 * profile's secrets. The authority is made once, the first time it's needed, and the server's
 * certificate is issued again when its name changes or it nears its end.
 */
export const createCertificates = (row: SecretRow, now: () => number = Date.now) => {
  let running: Promise<unknown> = Promise.resolve();

  // One change at a time, so two starts never make two authorities.
  const serial = <T>(work: () => Promise<T>) => {
    const next = running.then(work);

    running = next.catch(() => undefined);

    return next;
  };

  const read = async (): Promise<Stored | undefined> => {
    const parsed = StoredSchema.safeParse(await row.read());

    return parsed.success ? parsed.data : undefined;
  };

  const authority = (label: string) =>
    serial(async (): Promise<KeyedCertificate> => {
      const stored = await read();

      if (stored) return stored.authority;

      const made = createAuthority(label, now());

      await row.write({ authority: made });

      return made;
    });

  return {
    /** The authority, if there is one yet. */
    existing: async () => {
      const stored = await read();

      return stored ? publicAuthority(stored.authority.certificate) : undefined;
    },
    /** The authority, made now, named for this instance, if there isn't one yet. */
    authority: async (label: string) => publicAuthority((await authority(label)).certificate),
    /** A certificate for `hostname`, issued now unless the one held still serves. */
    server: (hostname: string, label: string) =>
      serial(async (): Promise<ServerCertificate> => {
        const stored = (await read()) ?? { authority: createAuthority(label, now()) };
        const request = { hostname, now: now() };

        if (stored.leaf && leafServes(stored.leaf, stored.authority.certificate, request))
          return stored.leaf;

        const leaf = { ...issueOwnLeaf(stored.authority, request), hostname };

        await row.write({ ...stored, leaf });

        return leaf;
      }),
  };
};
