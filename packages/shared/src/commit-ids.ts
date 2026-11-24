import * as z from 'zod/mini';

/**
 * Where a message may name a commit: a whole word of 7 to 40 lowercase hex digits with a digit in
 * it, so words like "defaced" aren't asked about. The checkout says which name a commit.
 */
export const COMMIT_IN_TEXT = /(?<![\w-])(?=[a-f0-9]*[0-9])[a-f0-9]{7,40}(?![\w-])/g;

export const commitCandidates = (text: string) => [...new Set(text.match(COMMIT_IN_TEXT) ?? [])];

export const COMMIT_RESOLVE_PATH = '/api/git/resolve';

export const COMMIT_MENTION = /^[a-f0-9]{7,64}$/;

export const GitResolveSchema = z.object({
  hashes: z.array(z.string().check(z.regex(COMMIT_MENTION))).check(z.minLength(1), z.maxLength(50)),
});

export const GitResolvedCommitSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('found'), id: z.string(), short: z.string(), subject: z.string() }),
  z.object({ state: z.literal('missing') }),
  z.object({ state: z.literal('ambiguous') }),
]);

export type GitResolvedCommit = z.infer<typeof GitResolvedCommitSchema>;

export const GitResolvedSchema = z.object({
  commits: z.record(z.string(), GitResolvedCommitSchema),
});

export type GitResolved = z.infer<typeof GitResolvedSchema>;
