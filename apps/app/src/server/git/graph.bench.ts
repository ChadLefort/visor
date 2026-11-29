import { emptyLanes, layOut } from './layout';
import type { LaneState } from './layout';

// 20,000 commits on 60 lines that fork and merge back, laid out once to the middle, as a page deep
// in a big repository's graph starts. Each run lays out the next 200 rows from there.
const LINES = 60;

const commits = Array.from({ length: 20_000 }, (_, at) => {
  const line = at % LINES;
  const parent = at + LINES < 20_000 ? `c${at + LINES}` : undefined;
  const merged = line === 0 && at + 1 < 20_000 ? [`c${at + 1}`] : [];

  return { id: `c${at}`, parents: [...(parent ? [parent] : []), ...merged] };
});

const middle: LaneState = emptyLanes();

for (const commit of commits.slice(0, 10_000)) layOut(middle, commit, 12);

const page = commits.slice(10_000, 10_200);

export const benchmarks: Record<string, () => unknown> = {
  'git: lay out a 200-row page across 60 lanes': () => {
    const state = structuredClone(middle);

    return page.map((commit) => layOut(state, commit, 12));
  },
};
