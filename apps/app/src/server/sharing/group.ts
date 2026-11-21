import { X509Certificate } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { newServerKey } from '@/server/local-backend/sharing/authority';
import { LOCAL_HOSTNAME } from '@/server/local-backend/sharing/rules';

import type { createCertificates } from './certificates';
import type { createListener } from './listener';

const logger = getLogger(['visor', 'sharing', 'group']);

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
  certificate: z.string().max(8192),
  authority: z.string().max(8192),
});

type GroupOptions = {
  certificates: Certificates;
  listener: ReturnType<typeof createListener>;
  /** Calls the instance holding the group's authority, signed with this one's link key. */
  ask?: (holder: string, body: unknown) => Promise<unknown>;
};

const hostnameOf = (listener: GroupOptions['listener']) => listener.current()?.hostname;

/**
 * One certificate authority for a linked group: the instance holding it signs the others'
 * certificates, so a phone that trusts it once trusts every instance in the group.
 */
export const createGroupCertificates = ({ certificates, listener, ask }: GroupOptions) => ({
  /** The authority behind this server's certificate, when it's Visor's, for others to pin. */
  issuing: async () => {
    const hostname = hostnameOf(listener);

    if (!hostname || (await listener.ownFiles())) return undefined;

    return certificates.issuing(hostname);
  },
  /**
   * Signs a linked member's certificate, for the name its own address has and no other. Only an
   * instance whose certificate is from its own authority holds the group's.
   */
  sign: async (member: string, input: unknown) => {
    const request = RequestSchema.safeParse(input);
    const hostname = hostnameOf(listener);

    if (!request.success || request.data.hostname !== new URL(member).hostname)
      throw new WorkflowControlError('invalid-request', 'Ask for your own network name.');

    if (!hostname || (await certificates.issuing(hostname))?.holder !== undefined)
      throw new WorkflowControlError(
        'invalid-request',
        "This instance doesn't hold the group's authority.",
      );

    return certificates.sign(Buffer.from(request.data.publicKey, 'base64'), request.data.hostname);
  },
  /** Asks the holder for this instance's certificate, keeps it and serves it. */
  adopt: async (holder: string) => {
    const hostname = hostnameOf(listener);

    if (!hostname || !ask || (await listener.ownFiles())) return;

    const key = newServerKey();

    const issued = IssuedSchema.parse(
      await ask(holder, { publicKey: Buffer.from(key.publicKey).toString('base64'), hostname }),
    );

    if (!new X509Certificate(issued.certificate).checkIssued(new X509Certificate(issued.authority)))
      throw new WorkflowControlError('unavailable', "The group's certificate didn't check out.");

    await certificates.adopt({
      authority: issued.authority,
      holder,
      leaf: { certificate: issued.certificate, privateKey: key.privateKey, hostname },
    });
    await listener.restart();
    logger.info("This instance now shares with the group's certificate.");
  },
  /** Asks again when the group's certificate nears its end. */
  due: async () => {
    const hostname = hostnameOf(listener);

    return hostname ? certificates.groupDue(hostname) : false;
  },
});
