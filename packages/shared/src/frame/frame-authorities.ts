export const FRAME_AUTHORITIES_MAX = 4;

export const FRAME_KEYS_MAX = 4;

/**
 * What a frame trusts beside its pinned certificate: a certificate one of `authorities` (PEM, the one
 * behind Visor's certificate first) signed, for one of `keys`, the SHA-256 of each public key (SPKI
 * DER, lowercase hex) Visor serves its own origin with. Visor keeps that key through renewals, so a
 * renewed certificate passes, and a removed member's, from the same authority, doesn't. Public: the
 * frame fetches them over the connection it already trusts, and they're public anyway.
 */
export type FrameAuthorities = {
  authorities: string[];
  keys: string[];
};
