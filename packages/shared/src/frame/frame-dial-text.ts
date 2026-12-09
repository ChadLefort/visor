const clamp = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);

// oxlint-disable-next-line visor/comments -- must match sizes in frame cards.css
// Mirrors the dial font sizes in the frame's cards/cards.css.
export const dialText = (diameter: number, scale: number) => ({
  action: clamp(14 * scale, 0.075 * diameter, 22 * scale),
  target: 0.28 * diameter,
  now: clamp(13 * scale, 0.06 * diameter, 18 * scale),
});

export const DIAL_TEXT_CASES: readonly {
  diameter: number;
  scale: number;
  shows: { action: number; target: number; now: number };
}[] = [
  { diameter: 400, scale: 1, shows: { action: 22, target: 112, now: 18 } },
  { diameter: 150, scale: 1, shows: { action: 14, target: 42, now: 13 } },
];
