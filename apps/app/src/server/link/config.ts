import { randomBytes, X509Certificate } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { PEM_MAX } from '@visor/shared/certificates';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
  instanceOrigin,
} from '@visor/shared/instances';
import { LINK_INSTANCE_HEADER, type LinkMember } from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { bearerKey, keyMatches } from '@/server/auth/key-hash';

const logger = getLogger(['visor', 'link', 'config']);

/**
 * What every linked instance shares, newest change winning field by field. `sync`, whether the group
 * syncs todos and calendars, lives only in the link, so it has no store of its own.
 */
export const FIELDS = [
  'name',
  'photo',
  'password',
  'keybindings',
  'vim',
  'appearance',
  'windowLook',
  'sync',
] as const;

export type Field = (typeof FIELDS)[number];

export type Shared = Partial<Record<Field, { value: unknown; at: number }>>;

/**
 * A member as the group keeps it: its key's hash, the authority its certificate is from and, on the
 * one member holding it, the group's authority, which signs the others' certificates.
 */
export type Member = LinkMember & { keyHash: string; ca?: string; holds?: string };

/** Who's linked and which one leads; it changes as a whole, newest winning. */
export type Group = { master: string; members: Member[]; at: number };

/**
 * This instance's link, kept in its secrets: its own key, the invites it has open, and the
 * certificate authorities it pinned when it linked with a matching code.
 */
export type LinkConfig = {
  self: string;
  key: string;
  group: Group;
  shared: Shared;
  invites: { hash: string; until: number }[];
  cas?: string[];
};

/** Whether a PEM is a certificate authority's certificate, as Visor's own authorities are. */
export const isAuthority = (pem: string) => {
  try {
    return new X509Certificate(pem).ca;
  } catch {
    return false;
  }
};

export const AuthoritySchema = z.string().max(PEM_MAX).refine(isAuthority);

/** How many authorities pinned by linking with a code an instance keeps, newest last. */
export const MAX_PINNED = 16;

const KEY = /^pil_[\w-]{43}$/;

export const newKey = () => `pil_${randomBytes(32).toString('base64url')}`;

/** An instance's own address: HTTPS, so the key never crosses the network in the clear. */
export const linkOrigin = (url: unknown) => {
  const origin = typeof url === 'string' ? instanceOrigin(url) : undefined;

  return origin === url && origin?.startsWith('https:') ? origin : undefined;
};

// A color or badge that isn't one is left out rather than costing the instance its place.
const MemberSchema = z.object({
  url: z.string().refine((url) => linkOrigin(url) !== undefined),
  name: InstanceNameSchema,
  color: z.optional(InstanceColorSchema).catch(undefined),
  icon: z.optional(InstanceIconSchema).catch(undefined),
});

const StoredMemberSchema = MemberSchema.extend({
  keyHash: z.string().regex(/^[0-9a-f]{64}$/),
  ca: AuthoritySchema.optional().catch(undefined),
  holds: AuthoritySchema.optional().catch(undefined),
});

const memberOf = ({ url, name, color, icon }: z.infer<typeof MemberSchema>): LinkMember => ({
  url,
  name,
  ...(color ? { color } : {}),
  ...(icon ? { icon } : {}),
});

export const parseMember = (value: unknown): LinkMember | undefined => {
  const parsed = MemberSchema.safeParse(value);

  return parsed.success ? memberOf(parsed.data) : undefined;
};

// Membership from another instance is taken whole, so a member that doesn't read never turns into a
// removal.
const GroupSchema = z.object({
  members: z.array(StoredMemberSchema),
  at: z.number(),
  master: z.unknown(),
});

export const parseGroup = (value: unknown): Group | undefined => {
  const parsed = GroupSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const members = parsed.data.members.map((member) => ({
    ...memberOf(member),
    keyHash: member.keyHash,
    ...(member.ca ? { ca: member.ca } : {}),
    ...(member.holds ? { holds: member.holds } : {}),
  }));

  const master = linkOrigin(parsed.data.master);

  if (!master || !members.some((member) => member.url === master)) return undefined;

  return { master, members, at: parsed.data.at };
};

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
  key: z.string().regex(KEY),
  self: z.unknown(),
  group: z.unknown(),
  shared: z.unknown(),
  invites: z.unknown(),
  cas: z.array(AuthoritySchema).max(MAX_PINNED).optional().catch(undefined),
});

const SavedGroupSchema = z.looseObject({ members: z.array(z.unknown()) });
const NamedSchema = z.looseObject({ url: z.string() });

// A saved member that no longer reads is dropped, so this instance stays linked to the rest.
const savedGroup = (value: unknown) => {
  const parsed = SavedGroupSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const members = parsed.data.members.filter((member) => {
    if (StoredMemberSchema.safeParse(member).success) return true;

    const named = NamedSchema.safeParse(member);

    logger.warning('Dropped saved linked member {url}, which no longer reads.', {
      url: named.success ? named.data.url : 'without an address',
    });

    return false;
  });

  return parseGroup({ ...parsed.data, members });
};

export const parseLinkConfig = (value: unknown): LinkConfig | undefined => {
  const parsed = LinkConfigSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const self = linkOrigin(parsed.data.self);
  const group = savedGroup(parsed.data.group);

  if (!self || !group) return undefined;

  const invites = z.array(z.unknown()).safeParse(parsed.data.invites);

  return {
    self,
    key: parsed.data.key,
    group,
    shared: parseShared(parsed.data.shared),
    invites: (invites.success ? invites.data : []).flatMap((item) => {
      const invite = InviteSchema.safeParse(item);

      return invite.success ? [{ hash: invite.data.hash, until: invite.data.until }] : [];
    }),
    ...(parsed.data.cas?.length ? { cas: parsed.data.cas } : {}),
  };
};

/**
 * The instance holding the group's authority and its certificate. Should two claim it, as when
 * each led while the other was away, the first by address keeps it and the other lets it go.
 */
export const groupAuthority = (group: Group) => {
  const holder = group.members
    .filter((member) => member.holds)
    .toSorted((left, right) => left.url.localeCompare(right.url))[0];

  return holder?.holds ? { holder: holder.url, certificate: holder.holds } : undefined;
};

/** The linked instance a call comes from, by its address and key. */
export const memberFrom = (group: Group, headers: Headers) => {
  const key = bearerKey(headers.get('authorization'));
  const url = headers.get(LINK_INSTANCE_HEADER);
  const member = group.members.find((item) => item.url === url);

  return key && KEY.test(key) && member && keyMatches(member.keyHash, key) ? member : undefined;
};

/** Whether a pasted invite's token is one this instance has open, which it then closes. */
export const takeInvite = (config: LinkConfig, token: string | undefined, now: number) => {
  const open = config.invites.filter((invite) => invite.until > now);

  const match =
    token === undefined ? undefined : open.find((invite) => keyMatches(invite.hash, token));

  config.invites = open.filter((invite) => invite !== match);

  return Boolean(match);
};

/** What the owner copies from the instance they link to: where it is and a one-time token. */
export const inviteCode = (url: string, token: string) =>
  Buffer.from(JSON.stringify({ url, token })).toString('base64url');

const InviteCodeSchema = z.object({
  url: z.string().refine((url) => linkOrigin(url) !== undefined),
  token: z.string().regex(KEY),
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

export const newerGroup = (local: Group, remote: Group) => (remote.at > local.at ? remote : local);

/** Takes each field from whichever side changed it last, and says which came from the other side. */
export const mergeShared = (local: Shared, remote: Shared) => {
  const merged: Shared = { ...local };
  const changed: Field[] = [];

  for (const field of FIELDS) {
    const theirs = remote[field];
    const ours = local[field];

    if (theirs && (!ours || theirs.at > ours.at)) {
      merged[field] = theirs;
      changed.push(field);
    }
  }

  return { merged, changed };
};
