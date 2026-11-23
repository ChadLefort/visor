import { GIT_LANE_COLORS, type GitLaneColor, type GitSegment } from '@visor/shared/git';

/**
 * Where the graph stands between two rows: the commit each lane waits for, and its colour. Lanes
 * are a function of the commits in order and nothing else, so a page laid out from the state the
 * last one ended with draws exactly what one long layout would.
 */
export type LaneState = {
  lanes: (string | null)[];
  colors: number[];
  nextColor: number;
  /** Commits still to come in a focused branch's history: its tips, then each one's parents. */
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
  while (lanes.length < from) lanes.push(null);

  const free = lanes.indexOf(null, from);

  return free < 0 ? lanes.length : free;
};

// A focused commit takes the first free lane; any other opens right of every focused lane, and of
// one kept for each focused tip still to come, so focused history keeps to the left.
const firstLane = ({ lanes, focused }: LaneState, isFocused: boolean) => {
  if (isFocused || !focused.size) return 0;

  const waited = new Set(lanes);
  const coming = [...focused].filter((id) => !waited.has(id)).length;

  return lanes.findLastIndex((waiting) => waiting !== null && focused.has(waiting)) + 1 + coming;
};

// Lanes past the cap fold into its last column, but only on a row that has more than fit.
const fold = (lines: Line[], node: number, cap: number) => {
  const widest = Math.max(node, ...lines.flatMap(({ from, to }) => [from, to])) + 1;

  if (widest <= cap) return { column: (lane: number) => lane, hidden: 0 };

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

/**
 * Lays out one commit below the rows before it, moving `state` on to the next row. A merge's
 * other parents open lanes of their own; a first parent another lane already waits for joins it in
 * the lower of the two lanes.
 */
export const layOut = (
  state: LaneState,
  commit: { id: string; parents: readonly string[] },
  cap: number,
): LaidOut => {
  const { lanes, colors, focused } = state;
  const lines: Line[] = [];
  const isFocused = focused.delete(commit.id);
  let node = lanes.indexOf(commit.id);

  if (isFocused) for (const parent of commit.parents) focused.add(parent);

  const from = firstLane(state, isFocused);

  for (const [lane, waiting] of lanes.entries())
    if (waiting !== null)
      lines.push({
        from: lane,
        to: waiting === commit.id ? node : lane,
        half: 'top',
        color: colors[lane],
      });

  if (node < 0) {
    node = freeLane(lanes, from);
    colors[node] = state.nextColor++;
  }

  const color = colors[node];

  for (const [lane, waiting] of lanes.entries()) if (waiting === commit.id) lanes[lane] = null;

  const passing = new Set(lanes.flatMap((waiting, lane) => (waiting === null ? [] : [lane])));
  const [first, ...others] = commit.parents;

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
      lines.push({ from: node, to: node, half: 'bottom', color });
      lines.push({ from: joined, to: node, half: 'bottom', color: colors[joined] });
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

  for (const lane of passing)
    if (lanes[lane] !== null)
      lines.push({ from: lane, to: lane, half: 'bottom', color: colors[lane] });

  while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();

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
