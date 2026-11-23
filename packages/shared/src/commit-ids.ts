import * as z from 'zod/mini';

/**
 * Where a message may name a commit: a whole word of 7 to 40 lowercase hex digits with a letter and
 * a digit in it, so years, counts and words like "defaced" aren't asked about.
 */
export const COMMIT_IN_TEXT =
  /(?<![\w-])(?=[a-f0-9]*[a-f])(?=[a-f0-9]*[0-9])[a-f0-9]{7,40}(?![\w-])/g;

/** The ids a text may name, each once, in the order it names them. */
export const commitCandidates = (text: string) => [...new Set(text.match(COMMIT_IN_TEXT) ?? [])];

/** Where the server says which of a message's ids name a commit, as Git's other routes are. */
export const COMMIT_RESOLVE_PATH = '/api/git/resolve';

/** A commit id as written in a message: 7 to 64 hex digits, a short one or a whole one. */
export const COMMIT_MENTION = /^[a-f0-9]{7,64}$/;

/** Commit ids a message names, to find which name a commit in the target's checkout. */
export const GitResolveSchema = z.object({
  hashes: z.array(z.string().check(z.regex(COMMIT_MENTION))).check(z.minLength(1), z.maxLength(50)),
});

/** What a written id names: one commit, none, or more than one it can't tell apart. */
export const GitResolvedCommitSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('found'), id: z.string(), short: z.string(), subject: z.string() }),
  z.object({ state: z.literal('missing') }),
  z.object({ state: z.literal('ambiguous') }),
]);

export type GitResolvedCommit = z.infer<typeof GitResolvedCommitSchema>;

/** Each id asked about, as it was asked, with what it names. */
export const GitResolvedSchema = z.object({
  commits: z.record(z.string(), GitResolvedCommitSchema),
});

export type GitResolved = z.infer<typeof GitResolvedSchema>;
