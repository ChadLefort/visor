import type { GithubHotSpot, GithubPullReview } from '@visor/shared/github';
import type { Project } from '@visor/shared/types';

import { captureGit } from '~/server/processes/git';

import type { createGithubPanel } from './panel';

const HOT_SPOTS = 12;
// The diff the agent reads with the ranking, leaving the context room for the description.
const PATCH_LIMIT = 10_000;

// What a reviewer can't skim: changes to stored data and what other code relies on, then the rest.
const RISKS = [
  { reason: 'migration', weight: 100, pattern: /(^|\/)migrations?\/|\.sql$/i },
  { reason: 'schema', weight: 60, pattern: /schema|\.(prisma|graphql|proto)$/i },
  {
    reason: 'public API',
    weight: 40,
    pattern: /(^|\/)(api|routes?)(\/|\.[cm]?[jt]sx?$)|\.d\.ts$|openapi/i,
  },
];

// Lockfiles, snapshots and generated code, which an agent can scan.
const SCANNABLE =
  /(^|\/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock)$|\.snap$|\.gen\.|(^|\/)(dist|vendor)\//;

type FileStat = Pick<GithubHotSpot, 'path' | 'additions' | 'deletions'>;

/** Each file's added and removed lines in a unified diff. */
export const patchStats = (patch: string) => {
  const files: FileStat[] = [];
  let current: FileStat | undefined;
  let inHunk = false;

  for (const line of patch.split('\n')) {
    const header = /^diff --git a\/.+ b\/(.+)$/.exec(line)?.[1];

    if (header) {
      current = { path: header, additions: 0, deletions: 0 };
      files.push(current);
      inHunk = false;
    } else if (line.startsWith('@@')) inHunk = true;
    else if (current && inHunk && line.startsWith('+')) current.additions += 1;
    else if (current && inHunk && line.startsWith('-')) current.deletions += 1;
  }

  return files;
};

const score = (file: FileStat, commits: number) =>
  RISKS.reduce((total, risk) => total + (risk.pattern.test(file.path) ? risk.weight : 0), 0) +
  Math.min(commits, 10) * 5 +
  Math.min(file.additions + file.deletions, 400) / 10;

/**
 * The files worth a human look, riskiest first: migrations, schema and public API, then the ones
 * that keep changing, then the biggest. Lockfiles and generated files are left to the agent.
 */
const rankHotSpots = (files: FileStat[], churn: Map<string, number>): GithubHotSpot[] =>
  files
    .filter((file) => !SCANNABLE.test(file.path))
    .map((file) => {
      const commits = churn.get(file.path) ?? 0;

      return {
        file: {
          ...file,
          commits,
          reasons: [
            ...RISKS.filter(({ pattern }) => pattern.test(file.path)).map(({ reason }) => reason),
            ...(commits ? [`${commits} commits in six months`] : []),
          ],
        },
        score: score(file, commits),
      };
    })
    .toSorted((a, b) => b.score - a.score)
    .slice(0, HOT_SPOTS)
    .map(({ file }) => file);

// How often each file changed lately, in the owner's checkout of the repository. Without one, or
// with git failing, nothing has churn.
const readChurn = async (folder: string | undefined, paths: string[], signal?: AbortSignal) => {
  const counts = new Map<string, number>();

  if (!folder || !paths.length) return counts;

  const result = await captureGit(
    [
      ...['-c', 'core.quotePath=false', '-C', folder, 'log', '--since=6.months.ago'],
      ...['--format=', '--name-only', '--', ...paths.slice(0, 200)],
    ],
    { timeout: 5000, signal },
  ).catch(() => undefined);

  if (!result?.ok) return counts;

  for (const path of result.stdout.split('\n'))
    if (path) counts.set(path, (counts.get(path) ?? 0) + 1);

  return counts;
};

// The project with the pull request's repository, when there's just one, as chats pick it.
const checkout = async (projects: () => Promise<Project[]>, repository: string) => {
  const name = repository.split('/')[1];
  const [project, ...others] = (await projects()).filter((item) => item.name === name);

  return others.length ? undefined : project?.path;
};

/** Reads a pull request for a chat about it: its hot spots and the start of its diff. */
export const createPullReview =
  (
    github: Pick<ReturnType<typeof createGithubPanel>, 'readPullDiff'>,
    projects: () => Promise<Project[]>,
  ) =>
  async (repository: string, number: number, signal?: AbortSignal): Promise<GithubPullReview> => {
    const [{ patch }, folder] = await Promise.all([
      github.readPullDiff(repository, number, signal),
      checkout(projects, repository),
    ]);

    const files = patchStats(patch);

    const churn = await readChurn(
      folder,
      files.map(({ path }) => path),
      signal,
    );

    return {
      hotSpots: rankHotSpots(files, churn),
      patch: patch.slice(0, PATCH_LIMIT),
      truncated: patch.length > PATCH_LIMIT,
    };
  };
