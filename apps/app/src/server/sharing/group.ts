import { X509Certificate } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { PEM_MAX } from '@visor/shared/certificates';
import { isLocalHostname } from '@visor/shared/network-names';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { AuthoritySchema, certificateFingerprint, publicKeyOf } from './authority';
import type { createCertificates } from './certificates';
import type { createListener } from './listener';
import { LOCAL_HOSTNAME } from './rules';

const logger = getLogger(['visor', 'sharing', 'group']);

/**
 * How long a member waits to ask the holder again after it couldn't, as when the holder hasn't
 * heard of it yet or is being updated.
 */
const RETRY_MS = 2 * 60_000;

type Certificates = ReturnType<typeof createCertificates>;

/** What a linked instance sends for its certificate: its key and the name it shares under. */
const RequestSchema = z.object({
  publicKey: z
    .string()
    .max(1024)
    .regex(/^[\w+/=]+$/),
  hostname: z.string().regex(LOCAL_HOSTNAME),
});

const IssuedSchema = z.object({
  certificate: z.string().max(PEM_MAX),
  authority: AuthoritySchema,
});

export type GroupAuthority = { holder: string; certificate: string };

type GroupOptions = {
  certificates: Certificates;
  listener: ReturnType<typeof createListener>;
  /** Calls the instance holding the group's authority, in a call this one signs. */
  ask?: (holder: string, body: unknown) => Promise<unknown>;
  /** The linked group's authority and the instance holding it, while this one is linked. */
  authority: () => GroupAuthority | undefined;
  /** The address the group knows this instance by. */
  self: () => string | undefined;
  /** The one `.local` name a member the group knows by another address registered with it. */
  memberHost: (url: string) => string | undefined;
  /** The SHA-256 of the changed group authority the owner confirmed, if they did. */
  confirmed: () => Promise<string | undefined>;
  /** Tells the group the `.local` name this instance is about to share under, so its holder signs it. */
  announce?: (hostname: string) => Promise<void>;
  now: () => number;
};

const hostnameOf = (listener: GroupOptions['listener']) => listener.current()?.hostname;

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : undefined);

/**
 * The one name a member may have a certificate for: the one in its own address when that's a
 * `.local` one, or else the `.local` name it registered with the group, as a member the group
 * reaches through a reverse proxy shares under a name of its own.
 */
const nameFor = (options: GroupOptions, member: string, hostname: string) => {
  const own = hostOf(member);

  return hostname === (own && isLocalHostname(own) ? own : options.memberHost(member));
};

/**
 * The group's authority when it isn't the one this instance took its certificate from, and the
 * owner hasn't confirmed the new one. A first certificate, taken as the owner links, needs no
 * second word; a change after that waits for them, since whoever leads the group picks it.
 */
const awaitingOwner = async ({ certificates, authority, confirmed }: GroupOptions) => {
  const group = authority();
  const held = await certificates.held();

  if (!group || !held || held.authority === group.certificate) return undefined;

  const fingerprint = certificateFingerprint(group.certificate);

  return (await confirmed()) === fingerprint
    ? undefined
    : { holder: group.holder, fingerprint, previous: certificateFingerprint(held.authority) };
};

const takenFrom = async (options: GroupOptions) => {
  const group = options.authority();

  if (
    !group ||
    group.holder === options.self() ||
    (await options.listener.ownFiles()) ||
    (await awaitingOwner(options))
  )
    return undefined;

  return group;
};

/**
 * Asks the holder for this instance's certificate when it shares with Visor's own, as a member of a
 * group with an authority, and has none from that authority yet, one from another, or one nearing
 * its end. Undefined when there's nothing to ask, or whom to ask otherwise.
 */
const wanted = async (options: GroupOptions) => {
  const { certificates, listener } = options;
  const group = await takenFrom(options);
  const hostname = hostnameOf(listener);

  if (!group || !hostname) return undefined;

  const held = await certificates.held();

  return held?.authority !== group.certificate || (await certificates.groupDue(hostname))
    ? group.holder
    : undefined;
};

const signedBy = async (
  { certificates, ask, authority }: GroupOptions,
  holder: string,
  hostname: string,
) => {
  if (!ask) throw new WorkflowControlError('unavailable', "This instance can't reach the holder.");

  // The key this server already serves with, so a frame that pinned it still reaches this one.
  const privateKey = await certificates.serverKey();
  const expected = authority()?.certificate;

  const answer = IssuedSchema.safeParse(
    await ask(holder, {
      publicKey: Buffer.from(publicKeyOf(privateKey)).toString('base64'),
      hostname,
    }),
  );

  const issued = answer.data;

  if (
    !issued ||
    (expected !== undefined && issued.authority !== expected) ||
    !new X509Certificate(issued.certificate).checkIssued(new X509Certificate(issued.authority))
  )
    throw new WorkflowControlError('unavailable', "The group's certificate didn't check out.");

  return {
    authority: issued.authority,
    holder,
    leaf: { certificate: issued.certificate, privateKey, hostname },
  };
};

/** Asks the holder for this instance's certificate, keeps it and serves it. */
const adoptFrom = async (options: GroupOptions, holder: string) => {
  const { certificates, listener, ask } = options;
  const hostname = hostnameOf(listener);

  if (!hostname || !ask || (await listener.ownFiles()) || (await awaitingOwner(options))) return;

  await certificates.adopt(await signedBy(options, holder, hostname));
  logger.info("This instance now shares with the group's certificate.");
};

// The holder only signs a name the group has heard, and signing first keeps the authority the same.
const renameIn = async (options: GroupOptions, hostname: string) => {
  // The certificate it holds is for the old name, and the new one would come from its own authority.
  if (await awaitingOwner(options))
    throw new WorkflowControlError(
      'invalid-request',
      "Compare and take the group's new certificates first, then change the name.",
    );

  const group = await takenFrom(options);

  if (!group || !options.ask) return;

  try {
    await options.announce?.(hostname);
    await options.certificates.take(await signedBy(options, group.holder, hostname));
  } catch (error) {
    logger.warning('The group did not sign {hostname}: {error}', { hostname, error });

    throw new WorkflowControlError(
      'invalid-request',
      `The linked group couldn't sign a certificate for ${hostname} yet, so this instance keeps its current name. Try again in a minute.`,
    );
  }
};

/**
 * One certificate authority for a linked group: the instance holding it signs the others'
 * certificates, so a phone that trusts it once trusts every instance in the group. The holder
 * signs even while it serves the owner's own certificate files itself.
 */
export const createGroupCertificates = (options: GroupOptions) => {
  const { certificates, listener } = options;
  let failedAt: number | undefined;
  const adopt = (holder: string) => adoptFrom(options, holder);

  return {
    /** The authority behind this server's certificate, when it's Visor's, for others to pin. */
    issuing: async () => {
      const hostname = hostnameOf(listener);

      if (!hostname || (await listener.ownFiles())) return undefined;

      return certificates.issuing(hostname);
    },
    /**
     * Signs a linked member's certificate, for a name `nameFor` allows it. Only the instance
     * holding the group's authority signs.
     */
    sign: async (member: string, input: unknown) => {
      const request = RequestSchema.safeParse(input);

      if (!request.success || !nameFor(options, member, request.data.hostname))
        throw new WorkflowControlError('invalid-request', 'Ask for your own network name.');

      const own = await certificates.existing();

      if (!own || own.certificate !== options.authority()?.certificate)
        throw new WorkflowControlError(
          'invalid-request',
          "This instance doesn't hold the group's authority.",
        );

      return certificates.sign(
        Buffer.from(request.data.publicKey, 'base64'),
        request.data.hostname,
      );
    },
    adopt,
    rename: (hostname: string) => renameIn(options, hostname),
    /** A changed group authority the owner has yet to confirm, with both SHA-256s to compare. */
    awaitingOwner: () => awaitingOwner(options),
    /**
     * Takes or renews this instance's certificate from the group's authority when it should. One
     * the holder couldn't give is asked for again two minutes later.
     */
    keep: async () => {
      const holder = await wanted(options);

      if (!holder || (failedAt !== undefined && options.now() - failedAt < RETRY_MS)) return;

      try {
        await adopt(holder);
        failedAt = undefined;
      } catch (error) {
        failedAt = options.now();
        logger.warning("The group's certificate could not be fetched: {error}", { error });
      }
    },
  };
};
