import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const TICKET_MS = 60_000;

/** How long a device stays signed in to a site after redeeming its ticket. */
export const SITE_SESSION_MS = 12 * 60 * 60_000;

/**
 * What lets a device into the mirrored sites without Visor's own session: a ticket in the address the
 * site list hands out, redeemed once at that site's mirror for a session the mirrors keep in a cookie
 * of their own. The session opens every mirror of this Visor, so a site can call its API on another.
 * Both are signed with a key that lives as long as this Visor runs, as its mirrors do.
 */
export const createSiteTickets = (now = Date.now) => {
  const key = randomBytes(32);
  const redeemed = new Map<string, number>();

  const sign = (kind: string, id: string, body: string) =>
    createHmac('sha256', key).update(`${kind}\n${id}\n${body}`).digest('base64url');

  const signed = (kind: string, id: string, expires: number, nonce = '') => {
    const body = `${expires}.${nonce}`;

    return `${body}.${sign(kind, id, body)}`;
  };

  const check = (kind: string, id: string, value: string) => {
    const [expires = '', nonce = '', mac = '', ...rest] = value.split('.');
    const expected = Buffer.from(sign(kind, id, `${expires}.${nonce}`));
    const given = Buffer.from(mac);

    if (rest.length || given.length !== expected.length || !timingSafeEqual(given, expected))
      return undefined;

    return Number(expires) > now() ? { nonce, expires: Number(expires) } : undefined;
  };

  return {
    issue: (id: string) => signed('ticket', id, now() + TICKET_MS, randomUUID()),
    /** Whether a ticket for this site is genuine, unexpired and unused, using it up when it is. */
    redeem: (id: string, ticket: string) => {
      const valid = check('ticket', id, ticket);

      for (const [nonce, expires] of redeemed) if (expires <= now()) redeemed.delete(nonce);

      if (!valid || redeemed.has(valid.nonce)) return false;

      redeemed.set(valid.nonce, valid.expires);

      return true;
    },
    session: () => signed('session', '', now() + SITE_SESSION_MS),
    admits: (session: string) => check('session', '', session) !== undefined,
  };
};

export type SiteTickets = ReturnType<typeof createSiteTickets>;
