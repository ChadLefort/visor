import * as z from 'zod/mini';

export const RELEASE_VERSION = /^\d+(?:\.\d+){0,2}$/;

/**
 * The commit a build came from, as macOS shows it beside the version in the About window: its
 * short hash, with `-dirty` when the checkout had uncommitted changes, or `no-commit` when it was
 * built without git, as from a source archive.
 */
export const BUILD_COMMIT_PATTERN = '(?:[0-9a-f]{7,40}(?:-dirty)?|no-commit)';

export const BUILD_COMMIT = new RegExp(`^${BUILD_COMMIT_PATTERN}$`);

export const BuildVersionSchema = z.object({
  version: z.string().check(z.regex(RELEASE_VERSION)),
  commit: z.string().check(z.regex(BUILD_COMMIT)),
});

export type BuildVersion = z.infer<typeof BuildVersionSchema>;

export const describeBuild = ({ version, commit }: BuildVersion) => `${version} (${commit})`;

export const isReleaseBuild = (build: string) =>
  new RegExp(`^${RELEASE_VERSION.source.slice(1, -1)} \\(`).test(build);

/**
 * The commit a build names, from `0.1.0 (abc123def)` or a bare commit, when it names a real one:
 * never `no-commit`, and never a build described as `from source` or `unrecorded`.
 */
export const knownCommit = (build: string | undefined) => {
  const commit = build && (/\(([^()]+)\)$/.exec(build)?.[1] ?? build);

  return commit && commit !== 'no-commit' && BUILD_COMMIT.test(commit) ? commit : undefined;
};
