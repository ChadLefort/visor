import type { GitGraphRow, GitSegment } from '@visor/shared/git';

/** How wide one lane is, in pixels. */
export const LANE_WIDTH = 16;

export const laneX = (lane: number) => lane * LANE_WIDTH + LANE_WIDTH / 2;

/**
 * A segment as an SVG path in a row `height` tall: straight down its lane, or an S curve from one
 * lane to the other within its half of the row.
 */
export const segmentPath = ({ from, to, half }: GitSegment, height: number) => {
  const top = half === 'top' ? 0 : height / 2;
  const bottom = top + height / 2;
  const start = laneX(from);
  const end = laneX(to);

  if (from === to) return `M${start} ${top}V${bottom}`;

  const middle = (top + bottom) / 2;

  return `M${start} ${top}C${start} ${middle} ${end} ${middle} ${end} ${bottom}`;
};

/** Whether the commit's node is drawn as HEAD's ring rather than a dot. */
export const isHead = (row: Pick<GitGraphRow, 'pills'>) =>
  row.pills.some(({ kind }) => kind === 'head');
