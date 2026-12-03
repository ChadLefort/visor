import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { GUIDED_REVIEW } from '@visor/shared/github/github';
import type { GithubPull, GithubPullChat, GithubPullDetail } from '@visor/shared/github/github';
import type { Project } from '@visor/shared/types';

import { captureGit } from '~/server/processes/git';

const HOT_SPOTS = 12;
const PATCH_LIMIT = 10_000;
const DESCRIPTION_LIMIT = 3000;

type HotSpot = {
  path: string;
  additions: number;
  deletions: number;
  commits: number;
  reasons: string[];
};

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

type FileStat = Pick<HotSpot, 'path' | 'additions' | 'deletions'>;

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

const rankHotSpots = (files: FileStat[], churn: Map<string, number>): HotSpot[] =>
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
const readChurn = async (directory: string | undefined, paths: string[], signal?: AbortSignal) => {
  const counts = new Map<string, number>();

  if (!directory || !paths.length) return counts;

  const result = await captureGit(
    [
      '-c',
      'core.quotePath=false',
      '-C',
      directory,
      'log',
      '--since=6.months.ago',
      '--format=',
      '--name-only',
      '--',
      ...paths.slice(0, 200),
    ],
    { timeout: 5000, signal },
  ).catch(() => undefined);

  if (!result?.ok) return counts;

  for (const path of result.stdout.split('\n')) {
    if (path) counts.set(path, (counts.get(path) ?? 0) + 1);
  }

  return counts;
};

const checkout = async (projects: () => Promise<Project[]>, repository: string) => {
  const name = repository.split('/')[1];
  const [project, ...others] = (await projects()).filter((item) => item.name === name);

  return others.length ? undefined : project?.path;
};

const diffHref = ({ repository, number }: GithubPull, path: string) =>
  `/github/${repository}/pull/${number}?tab=files&file=${encodeURIComponent(path)}`;

const hotSpotLine = (pull: GithubPull, spot: HotSpot, index: number) =>
  `${index + 1}. ${spot.path} (+${spot.additions} -${spot.deletions}${spot.reasons.map((reason) => `; ${reason}`).join('')}): ${diffHref(pull, spot.path)}`;

const GUIDE = [
  'Answer the first message with a guided review: the hot spots worth a human look, most important first.',
  'For each, link its file and lines as above, say in a sentence or two what changed and what to check.',
  'Skip what an agent can scan, like renames and mechanical edits, or list them together at the end. Keep it short.',
].join(' ');

/**
 * What Visor reads about the pull request with a chat's first message, which the page doesn't show:
 * the pull request, its riskiest files linked into its diff, and as much diff as fits.
 */
const pullChatContext = (
  { pull, body }: Pick<GithubPullDetail, 'pull' | 'body'>,
  hotSpots: HotSpot[],
  patch: string,
  guided: boolean,
) => {
  const description = body.trim();
  const shown = patch.slice(0, PATCH_LIMIT);

  return [
    `This chat is about pull request #${pull.number} "${pull.title}" in ${pull.repository} (${pull.url}) by ${pull.author}, merging ${pull.branch} into ${pull.base}, +${pull.additions} -${pull.deletions}. Read more with \`gh pr view ${pull.number} --repo ${pull.repository}\` and \`gh pr diff\`. Don't comment, review or push on GitHub unless the owner asks.`,
    description
      ? `Its description:\n\n${description.length > DESCRIPTION_LIMIT ? `${description.slice(0, DESCRIPTION_LIMIT)}…` : description}`
      : '',
    hotSpots.length
      ? `Changed files worth a human look, riskiest first (migrations, schema and public API, then churn, then size). Each opens in the owner's diff view; link a spot as a Markdown link to that address with \`&line=N\` added for the line in the new file, like [path:12-20](address&line=12).\n\n${hotSpots.map((spot, index) => hotSpotLine(pull, spot, index)).join('\n')}`
      : '',
    guided ? GUIDE : '',
    `The diff${shown.length < patch.length ? `, cut short; read the rest with gh pr diff` : ''}:\n\n\`\`\`diff\n${shown}\n\`\`\``,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_MESSAGE_LENGTH);
};

const firstMessage = (pull: GithubPull, guided: boolean) =>
  guided
    ? `${GUIDED_REVIEW} #${pull.number} ${pull.title}\n\nWalk me through the hot spots worth a look, most important first.`
    : `About #${pull.number} ${pull.title}\n\nGive me a short overview to start.`;

type PullSource = {
  readPull: (
    repository: string,
    number: number,
    signal?: AbortSignal,
  ) => Promise<Pick<GithubPullDetail, 'pull' | 'body'>>;
  readPullDiff: (
    repository: string,
    number: number,
    signal?: AbortSignal,
  ) => Promise<{ patch: string }>;
};

export const createPullChat =
  (github: PullSource, projects: () => Promise<Project[]>) =>
  async (
    repository: string,
    number: number,
    guided: boolean,
    signal?: AbortSignal,
  ): Promise<GithubPullChat> => {
    const [detail, { patch }, directory] = await Promise.all([
      github.readPull(repository, number, signal),
      github.readPullDiff(repository, number, signal),
      checkout(projects, repository),
    ]);

    const files = patchStats(patch);

    const churn = await readChurn(
      directory,
      files.map(({ path }) => path),
      signal,
    );

    return {
      content: firstMessage(detail.pull, guided),
      context: pullChatContext(detail, rankHotSpots(files, churn), patch, guided),
      ...(directory ? { folder: directory } : {}),
    };
  };
