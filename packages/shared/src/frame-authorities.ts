import * as z from 'zod/mini';

import { PEM_MAX } from './certificates';

/** The most authorities Visor hands a frame to trust at once. */
export const FRAME_AUTHORITIES_MAX = 4;

/** The most server keys Visor hands a frame to pin at once. */
export const FRAME_KEYS_MAX = 4;

/**
 * What a frame trusts beside its pinned certificate: a certificate one of `authorities` (PEM, the one
 * behind Visor's certificate first) signed, for one of `keys`, the SHA-256 of each public key (SPKI
 * DER, lowercase hex) Visor serves its own origin with. Visor keeps that key through renewals, so a
 * renewed certificate passes, and a removed member's, from the same authority, doesn't. Public: the
 * frame fetches them over the connection it already trusts, and they're public anyway.
 */
export const FrameAuthoritiesSchema = z.object({
  authorities: z
    .array(z.string().check(z.maxLength(PEM_MAX)))
    .check(z.maxLength(FRAME_AUTHORITIES_MAX)),
  keys: z.array(z.string().check(z.regex(/^[0-9a-f]{64}$/))).check(z.maxLength(FRAME_KEYS_MAX)),
});

export type FrameAuthorities = z.infer<typeof FrameAuthoritiesSchema>;
