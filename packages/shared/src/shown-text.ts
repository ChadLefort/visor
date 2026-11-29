import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments
/**
 * What a name GitHub reports may not hold: control characters, and the bidirectional overrides and
 * isolates that can make text read differently from what it is. Emoji joiners and soft hyphens, which
 * repositories really use in check and workflow names, are fine.
 */
export const UNSAFE_NAME_CHARACTERS = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

const UNSHOWN_CHARACTERS = /[\p{Cc}\p{Cf}]/u;

export const shownText = (max = 300, unshown = UNSHOWN_CHARACTERS) =>
  z.string().check(
    z.maxLength(max),
    z.refine((value) => !unshown.test(value)),
  );

export const PositiveIdSchema = z.int().check(z.positive());
