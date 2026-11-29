import { randomBytes } from 'node:crypto';

import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { keyMatches } from '~/server/auth/key-hash';
import { AuthoritySchema } from '~/server/sharing/authority';

import {
  type Descriptor,
  DescriptorSchema,
  type Group,
  linkOrigin,
  readGroup,
} from './group-document';
import { type SigningKeys, SigningKeysSchema } from './signing';

/** `sync` lives only in the link config and has no separate FieldStore. */
export const FIELDS = [
  'name',
  'photo',
  'password',
  'keybindings',
  'vim',
  'appearance',
  'windowLook',
  'showThinking',
  'sync',
] as const;

export type Field = (typeof FIELDS)[number];

export type Shared = Partial<Record<Field, { value: unknown; at: number }>>;

export type LinkConfig = {
  self: string;
  signing: SigningKeys;
  group: Group;
  own?: Descriptor;
  shared: Shared;
  invites: { hash: string; until: number }[];
  cas?: string[];
};

export const MAX_PINNED = 16;

const TOKEN = /^pil_[\w-]{43}$/;

export const newToken = () => `pil_${randomBytes(32).toString('base64url')}`;

export const STAMP_SKEW_MS = 5 * 60_000;

const SharedEntrySchema = z.object({ value: z.unknown(), at: z.number() });

export const parseShared = (value: unknown): Shared => {
  const parsed = z.record(z.string(), z.unknown()).safeParse(value);

  if (!parsed.success) return {};

  return Object.fromEntries(
    FIELDS.flatMap((field) => {
      const entry = SharedEntrySchema.safeParse(parsed.data[field]);

      return entry.success ? [[field, { value: entry.data.value, at: entry.data.at }]] : [];
    }),
  );
};

const InviteSchema = z.object({ hash: z.string(), until: z.number() });

const LinkConfigSchema = z.object({
  signing: SigningKeysSchema,
  self: z.unknown(),
  group: z.unknown(),
  own: DescriptorSchema.optional().catch(undefined),
  shared: z.unknown(),
  invites: z.unknown(),
  cas: z.array(AuthoritySchema).max(MAX_PINNED).optional().catch(undefined),
});

const parseLinkConfig = (value: unknown): LinkConfig | undefined => {
  const parsed = LinkConfigSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const self = linkOrigin(parsed.data.self);
  const group = readGroup(parsed.data.group);

  if (!self || !group) return undefined;

  const invites = z.array(z.unknown()).safeParse(parsed.data.invites);

  return {
    self,
    signing: parsed.data.signing,
    group,
    ...(parsed.data.own ? { own: parsed.data.own } : {}),
    shared: parseShared(parsed.data.shared),
    invites: (invites.success ? invites.data : []).flatMap((item) => {
      const invite = InviteSchema.safeParse(item);

      return invite.success ? [{ hash: invite.data.hash, until: invite.data.until }] : [];
    }),
    ...(parsed.data.cas?.length ? { cas: parsed.data.cas } : {}),
  };
};

export const RELINK = { relink: true } as const;

const RelinkSchema = z.object({ relink: z.literal(true) });

/**
 * A row that reads as neither a link config nor `RELINK` is a pre-signing group or damaged data;
 * it can't be carried over, so it reads as `ended` for the caller to clear.
 */
export const readLinkRow = (value: unknown) => {
  if (value === undefined || value === null) return {};

  if (RelinkSchema.safeParse(value).success) return { relink: true as const };

  const config = parseLinkConfig(value);

  return config ? { config } : { relink: true as const, ended: true as const };
};

export const savedConfig = (config: LinkConfig) => ({ ...config, group: config.group.signed });

export const takeInvite = (config: LinkConfig, token: string | undefined, now: number) => {
  const open = config.invites.filter((invite) => invite.until > now);

  const match =
    token === undefined ? undefined : open.find((invite) => keyMatches(invite.hash, token));

  config.invites = open.filter((invite) => invite !== match);

  return Boolean(match);
};

export const inviteCode = (url: string, token: string) =>
  Buffer.from(JSON.stringify({ url, token })).toString('base64url');

const InviteCodeSchema = z.object({
  url: z.string().refine((url) => linkOrigin(url) !== undefined),
  token: z.string().regex(TOKEN),
});

export const parseInviteCode = (code: string | undefined) => {
  try {
    const value: unknown = JSON.parse(Buffer.from(String(code).trim(), 'base64url').toString());
    const invite = InviteCodeSchema.safeParse(value);

    if (invite.success) return invite.data;
  } catch {
    // Falls through to the error below.
  }

  throw new WorkflowControlError(
    'invalid-request',
    'Paste the code the other instance showed under Settings, Linked instances.',
  );
};

/** Clamps remote timestamps to `now + STAMP_SKEW_MS` so a fast clock can't pin a field against later edits. */
export const mergeShared = (local: Shared, remote: Shared, now: number) => {
  const merged: Shared = { ...local };
  const changed: Field[] = [];

  for (const field of FIELDS) {
    const theirs = remote[field];
    const ours = local[field];
    const at = theirs ? Math.min(theirs.at, now + STAMP_SKEW_MS) : 0;

    if (theirs && (!ours || (at > ours.at && !Bun.deepEquals(theirs.value, ours.value)))) {
      merged[field] = { value: theirs.value, at };
      changed.push(field);
    }
  }

  return { merged, changed };
};
