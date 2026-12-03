import { GIT_LANE_COLORS } from '@visor/shared/git/git';
import type { GitLaneColor, GitSegment } from '@visor/shared/git/git';

export type LaneState = {
  lanes: (string | null)[];
  colors: number[];
  nextColor: number;
  focused: Set<string>;
};

export const emptyLanes = (focused: Iterable<string> = []): LaneState => ({
  lanes: [],
  colors: [],
  nextColor: 0,
  focused: new Set(focused),
});

type Line = { from: number; to: number; half: 'top' | 'bottom'; color: number };

export type LaidOut = {
  lane: number;
  color: GitLaneColor;
  segments: GitSegment[];
  hidden: number;
  focused: boolean;
};

const colorName = (color: number) => GIT_LANE_COLORS[color % GIT_LANE_COLORS.length];

const freeLane = (lanes: (string | null)[], from: number) => {
  while (lanes.length < from) {
    lanes.push(null);
  }

  const free = lanes.indexOf(null, from);

  return free < 0 ? lanes.length : free;
};

const firstLane = ({ lanes, focused }: LaneState, isFocused: boolean) => {
  if (isFocused || !focused.size) {
    return 0;
  }

  const waited = new Set(lanes);
  const coming = [...focused].filter((id) => !waited.has(id)).length;

  return lanes.findLastIndex((waiting) => waiting !== null && focused.has(waiting)) + 1 + coming;
};

const fold = (lines: Line[], node: number, cap: number) => {
  const widest = Math.max(node, ...lines.flatMap(({ from, to }) => [from, to])) + 1;

  if (widest <= cap) {
    return { column: (lane: number) => lane, hidden: 0 };
  }

  const last = cap - 1;

  const folded = new Set(
    lines.flatMap(({ from, to }) => [from, to]).filter((lane) => lane >= last),
  );

  return { column: (lane: number) => Math.min(lane, last), hidden: folded.size };
};

const drawn = (lines: Line[], column: (lane: number) => number) => {
  const seen = new Map<string, GitSegment>();

  for (const { from, to, half, color } of lines) {
    const segment = { from: column(from), to: column(to), half, color: colorName(color) };

    seen.set(`${segment.from} ${segment.to} ${half} ${segment.color}`, segment);
  }

  return [...seen.values()];
};

const connectParents = (
  state: LaneState,
  parents: readonly string[],
  node: number,
  color: number,
  from: number,
  passing: Set<number>,
  lines: Line[],
) => {
  const { lanes, colors } = state;
  const [first, ...others] = parents;

  if (first !== undefined) {
    const joined = lanes.indexOf(first);

    if (joined < 0) {
      lanes[node] = first;
      lines.push({ from: node, to: node, half: 'bottom', color });
    } else if (joined < node) {
      lines.push({ from: node, to: joined, half: 'bottom', color: colors[joined] });
    } else {
      lanes[joined] = null;
      passing.delete(joined);
      lanes[node] = first;
      lines.push(
        { from: node, to: node, half: 'bottom', color },
        { from: joined, to: node, half: 'bottom', color: colors[joined] },
      );
    }
  }

  for (const parent of others) {
    let lane = lanes.indexOf(parent);

    if (lane < 0) {
      lane = freeLane(lanes, from);
      lanes[lane] = parent;
      colors[lane] = state.nextColor++;
    }

    lines.push({ from: node, to: lane, half: 'bottom', color: colors[lane] });
  }
};

export const layOut = (
  state: LaneState,
  commit: { id: string; parents: readonly string[] },
  cap: number,
): LaidOut => {
  const { lanes, colors, focused } = state;
  const lines: Line[] = [];
  const isFocused = focused.delete(commit.id);
  let node = lanes.indexOf(commit.id);

  if (isFocused) {
    for (const parent of commit.parents) {
      focused.add(parent);
    }
  }

  const from = firstLane(state, isFocused);

  for (const [lane, waiting] of lanes.entries()) {
    if (waiting !== null) {
      lines.push({
        from: lane,
        to: waiting === commit.id ? node : lane,
        half: 'top',
        color: colors[lane],
      });
    }
  }

  if (node < 0) {
    node = freeLane(lanes, from);
    colors[node] = state.nextColor++;
  }

  const color = colors[node];

  for (const [lane, waiting] of lanes.entries()) {
    if (waiting === commit.id) {
      lanes[lane] = null;
    }
  }

  const passing = new Set(lanes.flatMap((waiting, lane) => (waiting === null ? [] : [lane])));

  connectParents(state, commit.parents, node, color, from, passing, lines);

  for (const lane of passing) {
    if (lanes[lane] !== null) {
      lines.push({ from: lane, to: lane, half: 'bottom', color: colors[lane] });
    }
  }

  while (lanes.length && lanes.at(-1) === null) {
    lanes.pop();
  }

  colors.length = lanes.length;

  const { column, hidden } = fold(lines, node, cap);

  return {
    lane: column(node),
    color: colorName(color),
    segments: drawn(lines, column),
    hidden,
    focused: isFocused,
  };
};
