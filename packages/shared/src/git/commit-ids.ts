import * as z from 'zod/mini';

// Requires a digit so plain hex words like "defaced" don't match.
export const COMMIT_IN_TEXT = /(?<![\w-])(?=[a-f0-9]*[0-9])[a-f0-9]{7,40}(?![\w-])/g;

export const commitCandidates = (text: string) => [...new Set(text.match(COMMIT_IN_TEXT) ?? [])];

// oxlint-disable-next-line visor/comments -- git %h grows past 7 chars in large repos
/** For a commit whose id is all that's at hand. Prefer the server's `short`, git's `%h`, which grows past 7 in large repositories. */
export const shortCommit = (id: string) => id.slice(0, 7);

/** A git object id: SHA-1, or SHA-256 in a repository that uses it. */
export const OBJECT_ID = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;

export const COMMIT_RESOLVE_PATH = '/api/git/resolve';

export const COMMIT_RESOLVE_LIMIT = 50;

export const COMMIT_MENTION = /^[a-f0-9]{7,64}$/;

export const GitResolveSchema = z.object({
  hashes: z
    .array(z.string().check(z.regex(COMMIT_MENTION)))
    .check(z.minLength(1), z.maxLength(COMMIT_RESOLVE_LIMIT)),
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
