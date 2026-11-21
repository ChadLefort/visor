import { X509Certificate } from 'node:crypto';

import * as z from 'zod';

import type { SecretRow } from '@/server/database/secret-rows';
import {
  createAuthority,
  issueLeaf,
  issueOwnLeaf,
  type KeyedCertificate,
  leafServes,
  type ServerCertificate,
} from '@/server/local-backend/sharing/authority';

import { createSerial } from './prefs';

const KeyedSchema = z.object({ certificate: z.string(), privateKey: z.string() });
const LeafSchema = KeyedSchema.extend({ hostname: z.string() });

const StoredSchema = z.object({
  authority: KeyedSchema,
  leaf: LeafSchema.optional().catch(undefined),
  /**
   * The linked group's authority, held by another instance, and the certificate it issued this
   * one, which phones that trust the group's authority trust too.
   */
  group: z
    .object({ authority: z.string(), holder: z.string(), leaf: LeafSchema })
    .optional()
    .catch(undefined),
});

type Stored = z.infer<typeof StoredSchema>;

/** The authority's certificate as phones and keychains take it, with its SHA-256 to show and pin. */
const publicAuthority = (certificate: string) => ({
  certificate,
  fingerprint: new X509Certificate(certificate).fingerprint256,
  der: new Uint8Array(new X509Certificate(certificate).raw),
});

/**
 * Visor's own certificate authority and the certificate this server holds, kept in the profile's
 * secrets. The authority is made once, the first time it's needed, and the server's certificate is
 * issued again when its name changes or it nears its end. A linked instance holds one from the
 * group's authority instead, as long as it serves.
 */
export const createCertificates = (row: SecretRow, now: () => number = Date.now) => {
  const serial = createSerial();

  const read = async (): Promise<Stored | undefined> => {
    const parsed = StoredSchema.safeParse(await row.read());

    return parsed.success ? parsed.data : undefined;
  };

  const groupServes = (stored: Stored | undefined, hostname: string) =>
    stored?.group && leafServes(stored.group.leaf, stored.group.authority, { hostname, now: now() })
      ? stored.group
      : undefined;

  const authority = (label: string) =>
    serial(async (): Promise<KeyedCertificate> => {
      const stored = await read();

      if (stored) return stored.authority;

      const made = createAuthority(label, now());

      await row.write({ authority: made });

      return made;
    });

  return {
    /** This instance's own authority, if there is one yet. */
    existing: async () => {
      const stored = await read();

      return stored ? publicAuthority(stored.authority.certificate) : undefined;
    },
    /** The authority, made now, named for this instance, if there isn't one yet. */
    authority: async (label: string) => publicAuthority((await authority(label)).certificate),
    /** The authority behind the certificate this server holds for `hostname`, and who holds it. */
    issuing: async (hostname: string) => {
      const stored = await read();
      const group = groupServes(stored, hostname);

      if (group) return { certificate: group.authority, holder: group.holder };

      return stored ? { certificate: stored.authority.certificate } : undefined;
    },
    /** The instance holding the group's authority, while this one has its certificate. */
    holder: async () => (await read())?.group?.holder,
    /** Whether the group's certificate for `hostname` is missing or nearing its end. */
    groupDue: async (hostname: string) => !groupServes(await read(), hostname),
    /** A certificate for `hostname`, the group's if it serves, else issued here as needed. */
    server: (hostname: string, label: string) =>
      serial(async (): Promise<ServerCertificate> => {
        const stored = (await read()) ?? { authority: createAuthority(label, now()) };
        const group = groupServes(stored, hostname);

        if (group) return group.leaf;

        const request = { hostname, now: now() };

        if (stored.leaf && leafServes(stored.leaf, stored.authority.certificate, request))
          return stored.leaf;

        const leaf = { ...issueOwnLeaf(stored.authority, request), hostname };

        await row.write({ ...stored, leaf });

        return leaf;
      }),
    /** Signs another linked instance's certificate with this instance's own authority. */
    sign: (publicKey: Uint8Array, hostname: string) =>
      serial(async () => {
        const stored = await read();

        if (!stored) throw new Error('This instance has no certificate authority.');

        return {
          certificate: issueLeaf(stored.authority, { publicKey, hostname, now: now() }),
          authority: stored.authority.certificate,
        };
      }),
    /** Keeps the certificate the group's authority issued this instance. */
    adopt: (group: { authority: string; holder: string; leaf: ServerCertificate }) =>
      serial(async () => {
        const stored = await read();

        if (!stored) throw new Error('This instance has no certificate authority.');

        if (!leafServes(group.leaf, group.authority, { hostname: group.leaf.hostname, now: now() }))
          throw new Error("The group's certificate doesn't serve this instance.");

        await row.write({ ...stored, group });
      }),
    /** Goes back to this instance's own authority, as when it leaves its group. */
    leave: () =>
      serial(async () => {
        const stored = await read();

        if (stored?.group) await row.write({ ...stored, group: undefined });
      }),
  };
};
