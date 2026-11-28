import { PEM_MAX } from '@visor/shared/certificates';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
  instanceOrigin,
} from '@visor/shared/instances';
import type { LinkMember } from '@visor/shared/link';
import * as z from 'zod';

import { isVisorAuthority } from '@/server/sharing/authority';
import { LOCAL_HOSTNAME } from '@/server/sharing/rules';

import {
  PublicKeySchema,
  SignatureSchema,
  type SigningKeys,
  signText,
  textSigned,
} from './signing';

/** An instance's own address: HTTPS, so nothing between linked instances crosses in the clear. */
export const linkOrigin = (url: unknown) => {
  const origin = typeof url === 'string' ? instanceOrigin(url) : undefined;

  return origin === url && origin?.startsWith('https:') ? origin : undefined;
};

/** A certificate authority held to what Visor's own may vouch for; no other is taken from a peer. */
export const AuthoritySchema = z.string().max(PEM_MAX).refine(isVisorAuthority);

const UrlSchema = z.string().refine((url) => linkOrigin(url) !== undefined);

// A color or badge that isn't one is left out rather than costing the instance its place.
const IdentitySchema = z.object({
  name: InstanceNameSchema,
  color: z.optional(InstanceColorSchema).catch(undefined),
  icon: z.optional(InstanceIconSchema).catch(undefined),
});

const TrustSchema = z.object({
  ca: AuthoritySchema.optional().catch(undefined),
  host: z.string().regex(LOCAL_HOSTNAME).optional().catch(undefined),
});

/**
 * What a member says of itself, which the leader writes into the group: its name and badge, the
 * authority its certificate is from, the one `.local` name it shares under when the group knows it
 * by another address, and the group's authority while it still holds it.
 */
export const DescriptorSchema = IdentitySchema.extend(TrustSchema.shape).extend({
  holding: AuthoritySchema.optional().catch(undefined),
});

export type Descriptor = z.infer<typeof DescriptorSchema>;

const MemberSchema = IdentitySchema.extend(TrustSchema.shape).extend({
  url: UrlSchema,
  key: PublicKeySchema,
  holds: AuthoritySchema.optional().catch(undefined),
});

/**
 * A member as the group keeps it: its public key, the authority its certificate is from, the
 * `.local` name it registered and, on the one member holding it, the group's authority, which
 * signs the others' certificates.
 */
export type Member = LinkMember & { key: string; ca?: string; holds?: string; host?: string };

const JoiningSchema = IdentitySchema.extend(TrustSchema.shape).extend({
  url: UrlSchema,
  key: PublicKeySchema,
});

/** An instance asking to join, with the public key it made for itself. */
export const parseJoining = (value: unknown) => {
  const parsed = JoiningSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
};

/** The lead passing from one member to the next, signed by the one that led. */
const HandoffSchema = z.object({
  from: UrlSchema,
  to: UrlSchema,
  key: PublicKeySchema,
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  signature: SignatureSchema,
});

type Handoff = z.infer<typeof HandoffSchema>;

/** How many changes of lead a group carries, so a member away for fewer still follows them. */
const MAX_HANDOFFS = 8;

const BodySchema = z.object({
  master: UrlSchema,
  members: z.array(MemberSchema).min(1).max(64),
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  handoffs: z.array(HandoffSchema).max(MAX_HANDOFFS),
});

/** The group as its leader wrote and signed it, kept and passed on byte for byte. */
const SignedGroupSchema = z.object({ body: z.string().max(1_000_000), signature: SignatureSchema });

type SignedGroup = z.infer<typeof SignedGroupSchema>;

/**
 * Who's linked and which one leads. Only the leader changes it, raising `version` and signing the
 * whole; everyone else keeps the leader's copy.
 */
export type Group = {
  master: string;
  members: Member[];
  version: number;
  handoffs: Handoff[];
  signed: SignedGroup;
};

type Content = Omit<Group, 'signed'>;

const defined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

/** Reads a group without judging who signed it; a member that doesn't read refuses it whole. */
export const readGroup = (value: unknown): Group | undefined => {
  const signed = SignedGroupSchema.safeParse(value);

  if (!signed.success) return undefined;

  try {
    const body = BodySchema.safeParse(JSON.parse(signed.data.body));
    const urls = body.success ? body.data.members.map((member) => member.url) : [];

    if (!body.success || new Set(urls).size !== urls.length || !urls.includes(body.data.master))
      return undefined;

    return {
      ...body.data,
      members: body.data.members.map((member) => defined(member)),
      signed: signed.data,
    };
  } catch {
    return undefined;
  }
};

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;

  if (!value || typeof value !== 'object') return JSON.stringify(value);

  return `{${Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join(',')}}`;
};

/** The group as its leader signs it: canonical JSON, sorted keys and no spacing. */
export const sealGroup = (keys: SigningKeys, content: Content): Group => {
  const body = canonical({
    master: content.master,
    members: content.members,
    version: content.version,
    handoffs: content.handoffs,
  });

  const group = readGroup({ body, signature: signText(keys, body) });

  if (!group) throw new Error('The linked group could not be written.');

  return group;
};

const handoffText = ({ from, to, key, version }: Omit<Handoff, 'signature'>) =>
  ['visor-link-lead-2', from, to, key, String(version)].join('\n');

/** The group with the lead handed to `next`, signed by the leader handing it on. */
export const handOff = (keys: SigningKeys, group: Group, next: Member): Group => {
  const handoff = { from: group.master, to: next.url, key: next.key, version: group.version + 1 };

  return sealGroup(keys, {
    master: next.url,
    members: group.members,
    version: handoff.version,
    handoffs: [
      ...group.handoffs,
      { ...handoff, signature: signText(keys, handoffText(handoff)) },
    ].slice(-MAX_HANDOFFS),
  });
};

const keyOf = (group: Group, url: string) =>
  group.members.find((member) => member.url === url)?.key;

/**
 * Whether a group is the leader's own: newer than the one held, and signed by the leader this
 * instance knows or by one the lead was handed to since, each handing on signed by the one before.
 * The version that hands the lead on is still signed by the leader handing it.
 */
export const succeeds = (held: Group, next: Group) => {
  let leader = { url: held.master, key: keyOf(held, held.master) };
  let signer = leader;

  if (next.version <= held.version) return false;

  for (const handoff of next.handoffs) {
    if (handoff.version <= held.version) continue;

    if (
      handoff.version > next.version ||
      handoff.from !== leader.url ||
      !leader.key ||
      !textSigned(leader.key, handoffText(handoff), handoff.signature)
    )
      return false;

    leader = { url: handoff.to, key: handoff.key };

    if (handoff.version < next.version) signer = leader;
  }

  return Boolean(
    next.master === leader.url &&
    keyOf(next, next.master) === leader.key &&
    signer.key &&
    textSigned(signer.key, next.signed.body, next.signed.signature),
  );
};

/**
 * Whether a group is signed by the leader it names, which is all an instance joining can check:
 * it has no leader of its own yet, and takes this one on the word of the invite it joined with.
 */
export const signedByItsLeader = (group: Group) => {
  const last = group.handoffs.at(-1);
  const key = keyOf(group, last?.version === group.version ? last.from : group.master);

  return Boolean(key && textSigned(key, group.signed.body, group.signed.signature));
};

/**
 * The instance holding the group's authority and its certificate. Only the leader says who holds
 * it; should two entries carry one, the first by address counts.
 */
export const groupAuthority = (group: Group) => {
  const holder = group.members
    .filter((member) => member.holds)
    .toSorted((left, right) => left.url.localeCompare(right.url))[0];

  return holder?.holds ? { holder: holder.url, certificate: holder.holds } : undefined;
};

/** The member a signed call came from, with the key it signed under. */
export type LinkCaller = LinkMember & { key: string };

export const publicMember = ({
  key: _key,
  ca: _ca,
  holds: _holds,
  host: _host,
  ...member
}: Member): LinkMember => member;
