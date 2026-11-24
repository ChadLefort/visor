import {
  GIT_DEFAULT_LANES,
  GIT_LANE_COLORS,
  type GitCommitSummary,
  type GitGraphPage,
  type GitGraphRow,
  type GitSegment,
} from '@visor/shared/git';

/** A commit as the fixture keeps it, newest first, before the graph lays it out. */
export type FixtureCommit = GitCommitSummary;

const colorOf = (lane: number) => GIT_LANE_COLORS[lane % GIT_LANE_COLORS.length] ?? 'blue';

const free = (lanes: (string | null)[]) => {
  const at = lanes.indexOf(null);

  return at < 0 ? lanes.length : at;
};

/**
 * Lays out commits one row at a time, as the server does: each line of history keeps its lane, and
 * lanes past `cap` fold into the last column. Only for fixtures; the page never lays out a graph.
 */
export const graphLayout = (cap = GIT_DEFAULT_LANES) => {
  const lanes: (string | null)[] = [];
  const fold = (lane: number) => Math.min(lane, cap - 1);

  return (commit: FixtureCommit, own = false): GitGraphRow => {
    let lane = lanes.indexOf(commit.id);

    if (lane < 0) {
      lane = free(lanes);
      lanes[lane] = commit.id;
    }

    const segments: GitSegment[] = [];

    lanes.forEach((expected, at) => {
      if (expected !== null)
        segments.push({
          from: at,
          to: expected === commit.id ? lane : at,
          half: 'top',
          color: colorOf(at),
        });
    });
    lanes.forEach((expected, at) => {
      if (expected === commit.id) lanes[at] = null;
    });

    const [first, ...others] = commit.parents;
    const fresh = new Set<number>();

    lanes[lane] = first ?? null;

    for (const parent of others) {
      let to = lanes.indexOf(parent);

      if (to < 0) {
        to = free(lanes);
        lanes[to] = parent;
        fresh.add(to);
      }

      segments.push({ from: lane, to, half: 'bottom', color: colorOf(to) });
    }

    lanes.forEach((expected, at) => {
      if (expected !== null && !fresh.has(at))
        segments.push({ from: at, to: at, half: 'bottom', color: colorOf(at) });
    });

    while (lanes.length && lanes.at(-1) === null) lanes.pop();

    const folded = new Map<string, GitSegment>();

    for (const segment of segments) {
      const next = { ...segment, from: fold(segment.from), to: fold(segment.to) };

      folded.set(`${next.from}:${next.to}:${next.half}`, next);
    }

    const open = lanes.filter((expected) => expected !== null).length;

    return {
      ...commit,
      lane: fold(lane),
      color: colorOf(lane),
      segments: [...folded.values()],
      hidden: lanes.length > cap ? Math.max(0, open - (cap - 1)) : 0,
      own,
      dim: false,
    };
  };
};

/** A page of laid-out rows, with the columns it draws and the overflow it needed. */
export const graphPage = (
  rows: GitGraphRow[],
  cap: number,
  cursor: string | null,
): GitGraphPage => {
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

  return [...digits].toReversed().join('') + digits.repeat(4);
};

/** The commit index an id of the huge repository was made from. */
export const hugeIndex = (id: string) => Number.parseInt(id.slice(-8), 16);

const AUTHORS: FixtureCommit['author'][] = [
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

/** The huge repository's branch count: each is a line of history that never ends. */
const HUGE_BRANCHES = 56;

export const HUGE_COMMITS = 100_000;

export const HUGE_REFS = 2000;

const hugeBranch = (branch: number) =>
  branch === 0 ? 'main' : `TEST-${1000 + branch}-chamber-${branch}`;

/**
 * Commit `index` of a repository with 100,000 commits on 56 branches that never end: each branch is a
 * chain of every 56th commit, and main merges another branch in every tenth of its own.
 */
export const hugeCommit = (index: number): FixtureCommit => {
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

/** A ref of the huge repository: a branch head for each line, then tags down its history. */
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
