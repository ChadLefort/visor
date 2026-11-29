import { X509Certificate } from 'node:crypto';

import * as z from 'zod';

import type { SecretRow } from '~/server/database/secret-rows';
import { createSerial } from '~/server/runtime/serialize';

import {
  certificateFingerprint,
  createAuthority,
  issueLeaf,
  issueOwnLeaf,
  leafServes,
  newServerKey,
  type ServerCertificate,
} from './authority';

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
  /**
   * The private key every certificate this server holds is for, its own and the group's, kept
   * through renewals, renames and linking, so a wall frame pins the key and nothing else passes.
   */
  key: z.string().optional(),
});

type Stored = z.infer<typeof StoredSchema>;

/**
 * The profile has certificate data this build can't read. Visor never makes a new authority over
 * it, since phones, Macs, frames and linked instances trust the one it holds.
 */
export class UnreadableCertificatesError extends Error {
  constructor() {
    super(
      "Visor's certificates in this profile can't be read, so it won't replace the authority your devices trust. Restore a backup of the profile to share again.",
    );
    this.name = 'UnreadableCertificatesError';
  }
}

/** The authority's certificate as phones and keychains take it, with its SHA-256 to show and pin. */
export const publicAuthority = (certificate: string) => ({
  certificate,
  fingerprint: certificateFingerprint(certificate),
  der: new Uint8Array(new X509Certificate(certificate).raw),
});

type Store = { row: SecretRow; read: () => Promise<Stored | undefined>; now: () => number };

const groupServes = (stored: Stored | undefined, hostname: string, now: number) =>
  stored?.group && leafServes(stored.group.leaf, stored.group.authority, { hostname, now })
    ? stored.group
    : undefined;

// A profile from before the key was kept goes on with the key it serves with now.
const serverKeyOf = (stored: Stored) =>
  stored.key ?? stored.group?.leaf.privateKey ?? stored.leaf?.privateKey;

const ownAuthority = async ({ row, read, now }: Store, label: string) => {
  const stored = await read();

  if (stored) return stored.authority;

  const made = createAuthority(label, now());

  await row.write({ authority: made });

  return made;
};

const serverFor = async (
  { row, read, now }: Store,
  hostname: string,
  label: string,
): Promise<ServerCertificate> => {
  const stored = (await read()) ?? { authority: createAuthority(label, now()) };
  const group = groupServes(stored, hostname, now());

  if (group) return group.leaf;

  const request = { hostname, now: now() };
  const key = serverKeyOf(stored) ?? newServerKey().privateKey;

  if (
    stored.leaf?.privateKey === key &&
    leafServes(stored.leaf, stored.authority.certificate, request)
  )
    return stored.leaf;

  const leaf = { ...issueOwnLeaf(stored.authority, request, key), hostname };

  await row.write({ ...stored, key, leaf });

  return leaf;
};

const keepKey = async ({ row, read }: Store) => {
  const stored = await read();

  if (!stored) throw new Error('This instance has no certificate authority.');

  const key = serverKeyOf(stored) ?? newServerKey().privateKey;

  if (stored.key !== key) await row.write({ ...stored, key });

  return key;
};

const adoptGroup = async (
  { row, read, now }: Store,
  group: { authority: string; holder: string; leaf: ServerCertificate },
) => {
  const stored = await read();

  if (!stored) throw new Error('This instance has no certificate authority.');

  if (!leafServes(group.leaf, group.authority, { hostname: group.leaf.hostname, now: now() }))
    throw new Error("The group's certificate doesn't serve this instance.");

  await row.write({ ...stored, group });
};

const signMember = async ({ read, now }: Store, publicKey: Uint8Array, hostname: string) => {
  const stored = await read();

  if (!stored) throw new Error('This instance has no certificate authority.');

  return {
    certificate: issueLeaf(stored.authority, { publicKey, hostname, now: now() }),
    authority: stored.authority.certificate,
  };
};

const leaveGroup = async ({ row, read }: Store) => {
  const stored = await read();

  if (stored?.group) await row.write({ ...stored, group: undefined });
};

/**
 * Visor's own certificate authority and the certificate this server holds, kept in the profile's
 * secrets. The authority is made once, the first time it's needed, and the server's certificate is
 * issued again when its name changes or it nears its end. A linked instance holds one from the
 * group's authority instead, as long as it serves. Adopting or leaving the group's calls `restart`,
 * since the listener serves the certificate it had until then.
 */
export const createCertificates = (
  row: SecretRow,
  { restart, now = Date.now }: { restart: () => Promise<void>; now?: () => number },
) => {
  const serial = createSerial();

  // Nothing saved is no authority yet; something saved that doesn't parse is never written over.
  const read = async (): Promise<Stored | undefined> => {
    const saved = await row.read();

    if (saved === undefined) return undefined;

    const parsed = StoredSchema.safeParse(saved);

    if (!parsed.success) throw new UnreadableCertificatesError();

    return parsed.data;
  };

  // What Settings and the frames are shown reads as none, so they still load.
  const peek = () =>
    read().catch((error: unknown) => {
      if (error instanceof UnreadableCertificatesError) return undefined;

      throw error;
    });

  const store = { row, read, now };

  return {
    existing: async () => {
      const stored = await peek();

      return stored ? publicAuthority(stored.authority.certificate) : undefined;
    },
    authority: async (label: string) =>
      publicAuthority((await serial(() => ownAuthority(store, label))).certificate),
    /** The authority behind the certificate this server holds for `hostname`, and who holds it. */
    issuing: async (hostname: string) => {
      const stored = await peek();
      const group = groupServes(stored, hostname, now());

      if (group) return { certificate: group.authority, holder: group.holder };

      return stored ? { certificate: stored.authority.certificate } : undefined;
    },
    /** The group's authority and who holds it, while this one has a certificate from it. */
    held: async () => {
      const group = (await peek())?.group;

      return group ? { authority: group.authority, holder: group.holder } : undefined;
    },
    /** Whether the group's certificate for `hostname` is missing or nearing its end. */
    groupDue: async (hostname: string) => !groupServes(await peek(), hostname, now()),
    /** A certificate for `hostname`, the group's if it serves, else issued here as needed. */
    server: (hostname: string, label: string) => serial(() => serverFor(store, hostname, label)),
    /** The key this server's certificates are for, made now if there's none yet. */
    serverKey: () => serial(() => keepKey(store)),
    /** Signs another linked instance's certificate with this instance's own authority. */
    sign: (publicKey: Uint8Array, hostname: string) =>
      serial(() => signMember(store, publicKey, hostname)),
    take: (group: Parameters<typeof adoptGroup>[1]) => serial(() => adoptGroup(store, group)),
    adopt: async (group: Parameters<typeof adoptGroup>[1]) => {
      await serial(() => adoptGroup(store, group));
      await restart();
    },
    leave: async () => {
      await serial(() => leaveGroup(store));
      await restart();
    },
  };
};
