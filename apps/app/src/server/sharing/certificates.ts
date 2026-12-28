import { X509Certificate } from 'node:crypto';

import * as z from 'zod';

import type { SecretRow } from '~/server/database/secret-rows';
import { createSerial } from '~/server/runtime/serialize';

import {
  certificateFingerprint,
  createAuthority,
  endsWithAuthority,
  issueLeaf,
  issueOwnLeaf,
  leafServes,
  newServerKey,
  RENEW_MS,
} from './authority';
import type { ServerCertificate } from './authority';

const KeyedSchema = z.object({ certificate: z.string(), privateKey: z.string() });
const LeafSchema = KeyedSchema.extend({ hostname: z.string() });

const StoredSchema = z.object({
  authority: KeyedSchema,
  leaf: LeafSchema.optional().catch(undefined),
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

class UnreadableCertificatesError extends Error {
  constructor() {
    super(
      "Visor's certificates in this profile can't be read, so it won't replace the authority your devices trust. Restore a backup of the profile to share again.",
    );
    this.name = 'UnreadableCertificatesError';
  }
}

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

// oxlint-disable-next-line visor/comments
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
  ) {
    return stored.leaf;
  }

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

  if (!leafServes(group.leaf, group.authority, { hostname: group.leaf.hostname, now: now() })) {
    throw new Error("The group's certificate doesn't serve this instance.");
  }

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

export const createCertificates = (
  row: SecretRow,
  { restart, now }: { restart: () => Promise<void>; now: () => number },
) => {
  const serial = createSerial();

  const read = async (): Promise<Stored | undefined> => {
    const saved = await row.read();

    if (saved === undefined) return undefined;

    const parsed = StoredSchema.safeParse(saved);

    if (!parsed.success) throw new UnreadableCertificatesError();

    return parsed.data;
  };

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
    issuing: async (hostname: string) => {
      const stored = await peek();
      const group = groupServes(stored, hostname, now());

      if (group) return { certificate: group.authority, holder: group.holder };

      return stored ? { certificate: stored.authority.certificate } : undefined;
    },
    held: async () => {
      const group = (await peek())?.group;

      return group ? { authority: group.authority, holder: group.holder } : undefined;
    },
    renewalDue: async (hostname: string) => {
      const stored = await peek();
      const untilExpiry = now() - RENEW_MS;

      if (!stored?.leaf || groupServes(stored, hostname, untilExpiry)) return false;

      const { leaf, authority } = stored;

      return (
        !leafServes(leaf, authority.certificate, { hostname, now: now() }) &&
        !endsWithAuthority(leaf, authority.certificate)
      );
    },
    groupDue: async (hostname: string) => !groupServes(await peek(), hostname, now()),
    server: (hostname: string, label: string) => serial(() => serverFor(store, hostname, label)),
    serverKey: () => serial(() => keepKey(store)),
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
