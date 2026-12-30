import type { GIT_ROUTES, GitAuthorPerson, GitCommit, GitGraphRow } from '@visor/shared/git/git';
import type * as z from 'zod/mini';

type CommitSummary = Omit<GitCommit, 'body' | 'committer' | 'files'>;

export const graphPage = (
  rows: GitGraphRow[],
  cap: number,
  cursor: string | null,
): z.output<typeof GIT_ROUTES.graph.answer> => {
  const widest = Math.max(
    1,
    ...rows.flatMap((row) => [
      row.lane + 1,
      ...row.segments.map(({ from, to }) => Math.max(from, to) + 1),
    ]),
  );

  const hidden = Math.max(0, ...rows.map((row) => row.hidden));

  return {
    rows,
    search: null,
    lanes: Math.min(widest, cap),
    overflow: hidden ? cap - 1 : null,
    hidden,
    cursor,
  };
};

const hex = (index: number) => {
  const digits = index.toString(16).padStart(8, '0');

  return Array.from(digits).toReversed().join('') + digits.repeat(4);
};

export const hugeIndex = (id: string) => Number.parseInt(id.slice(-8), 16);

const AUTHORS: GitAuthorPerson[] = [
  {
    name: 'Chell Johnson',
    email: 'chell.johnson@aperture.example',
    avatar: '/api/git/avatar/u5001',
    tone: 'cyan',
  },
  {
    name: 'Doug Rattmann',
    email: 'doug.rattmann@aperture.example',
    avatar: '/api/git/avatar/u5002',
    tone: 'red',
  },
  { name: 'Cave Johnson', email: 'cave.johnson@aperture.example', avatar: null, tone: 'blue' },
];

const HUGE_BRANCHES = 56;

export const HUGE_COMMITS = 100_000;

export const HUGE_REFS = 2000;

const hugeBranch = (branch: number) =>
  branch === 0 ? 'main' : `TEST-${1000 + branch}-chamber-${branch}`;

export const hugeCommit = (index: number): CommitSummary => {
  const branch = index % HUGE_BRANCHES;
  const parent = index + HUGE_BRANCHES;
  const step = index / HUGE_BRANCHES;
  const merged = index + 1 + (step % (HUGE_BRANCHES - 1));
  const parents = parent < HUGE_COMMITS ? [hex(parent)] : [];

  if (branch === 0 && step % 10 === 0 && merged < HUGE_COMMITS) parents.push(hex(merged));

  return {
    id: hex(index),
    short: hex(index).slice(0, 7),
    parents,
    subject: `${hugeBranch(branch)}: Test chamber step ${HUGE_COMMITS - index}`,
    author: AUTHORS[index % AUTHORS.length] ?? {
      name: 'Chell Johnson',
      email: '',
      avatar: null,
      tone: 'blue',
    },
    date: new Date(Date.UTC(2026, 10, 22) - index * 600_000).toISOString(),
    pills:
      index < HUGE_BRANCHES
        ? [
            ...(index === 1 ? [{ kind: 'head' as const, name: 'HEAD' }] : []),
            { kind: 'branch' as const, name: hugeBranch(branch), current: index === 1 },
          ]
        : [],
  };
};

export const hugeRef = (index: number) =>
  index < HUGE_BRANCHES
    ? {
        kind: 'branch' as const,
        name: hugeBranch(index),
        target: hex(index),
        date: hugeCommit(index).date,
      }
    : {
        kind: 'branch' as const,
        name: `TEST-${2000 + index}-old-chamber`,
        target: hex(index * 40),
        date: hugeCommit(index * 40).date,
      };
