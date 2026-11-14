/** How far the pupil may move from centre, in the mark's own pixels. */
const REACH = 3;

export type Look = { x: number; y: number };

/** Where the pupil sits to look from `from` toward `to`: whole pixels, inside the lens. */
export const lookToward = (from: Look, to: Look): Look => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);

  if (distance < 24) return { x: 0, y: 0 };

  const reach = Math.min(REACH, distance / 120);

  return { x: Math.round((dx / distance) * reach), y: Math.round((dy / distance) * reach) };
};
