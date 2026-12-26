import { dividerMiddle, dividerPosition, dividerShare } from './pane-frames';
import type { PaneDivider } from './pane-frames';

const FRACTIONS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75];
const REACH = 6;

export const settle = (
  position: number,
  divider: PaneDivider,
  dividers: readonly PaneDivider[],
) => {
  const others = dividers
    .filter((other) => other.axis === divider.axis && other.path.join() !== divider.path.join())
    .map(dividerMiddle);

  const [nearest] = [...FRACTIONS.map((share) => dividerPosition(divider, share)), ...others]
    .filter((point) => {
      const reached = dividerPosition(divider, dividerShare(divider, point));

      return Math.abs(reached - point) < 0.5;
    })
    .toSorted((a, b) => Math.abs(a - position) - Math.abs(b - position));

  return nearest !== undefined && Math.abs(nearest - position) <= REACH
    ? { position: nearest, snapped: true }
    : { position, snapped: false };
};
