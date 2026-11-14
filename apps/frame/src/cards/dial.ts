import { cardBox, type CardSize } from '@visor/shared/frame-cards';

/** The dial's box, center and radius, as `CardSizes.dc.html` draws it. */
export const DIAL = { width: 200, height: 181, cx: 100, cy: 100, r: 80 } as const;

// Three quarters of a turn, from the bottom left round the top to the bottom right.
const START = 135;
const SWEEP = 270;

const point = (degrees: number) => {
  const radians = (degrees * Math.PI) / 180;

  return {
    x: Math.round((DIAL.cx + DIAL.r * Math.cos(radians)) * 10) / 10,
    y: Math.round((DIAL.cy + DIAL.r * Math.sin(radians)) * 10) / 10,
  };
};

const arc = (from: number, to: number) => {
  const a = point(START + from * SWEEP);
  const b = point(START + to * SWEEP);
  const large = (to - from) * SWEEP > 180 ? 1 : 0;

  return `M ${a.x} ${a.y} A ${DIAL.r} ${DIAL.r} 0 ${large} 1 ${b.x} ${b.y}`;
};

/**
 * The dial for a target in a mode, as Home Assistant lights it whatever the thermostat is doing: the
 * whole track, heat's part from the start to the target, cool's from the target to the end, both
 * for heat and cool, and the knob at the target.
 */
export const dialPaths = (target: number, range: { min: number; max: number }, mode: string) => {
  const share = Math.max(0, Math.min(1, (target - range.min) / (range.max - range.min || 1)));

  return {
    track: arc(0, 1),
    heat: mode === 'heat' || mode === 'heat_cool' ? arc(0, share) : undefined,
    cool: mode === 'cool' || mode === 'heat_cool' ? arc(share, 1) : undefined,
    knob: point(START + share * SWEEP),
  };
};

// The margin each card keeps inside its cells, in px at scale 1.
const MARGIN = 8;

/** A card's size in px on the 1280 by 800 frame, from its cells, at the owner's scale. */
export const cardPixels = (size: CardSize, scale: number) => {
  const box = cardBox(size);

  return {
    width: box.width + 2 * MARGIN - 2 * MARGIN * scale,
    height: box.height + 2 * MARGIN - 2 * MARGIN * scale,
  };
};

/**
 * The dial card's parts, in px at scale 1, as `cards.css` draws them: its padding, the title, the
 * modes row and the footer, each with the space above it, and the steps' buttons and gaps.
 */
export const DIAL_PARTS = {
  padTop: 14,
  padSide: 18,
  padBottom: 12,
  title: 48,
  modes: 12 + 56,
  footer: 12 + 22,
  step: 56,
  stepGap: 16,
  // Space kept between the room's reading and the steps in the dial's gap.
  clear: 8,
} as const;

/** The dial's box is this tall for its width, from its view box. */
export const DIAL_RATIO = DIAL.height / DIAL.width;

// The open gap at the bottom runs between the arc's round ends, as a share of the diameter.
const GAP_WIDTH = (2 * DIAL.r * Math.SQRT1_2 - 12) / DIAL.width;

const clamp = (low: number, value: number, high: number) => Math.min(Math.max(value, low), high);

/** The dial's text sizes for a diameter, as `cards.css` sets them: the target is 0.28 of it. */
export const dialText = (diameter: number, scale: number) => ({
  action: clamp(14 * scale, 0.075 * diameter, 22 * scale),
  target: 0.28 * diameter,
  now: clamp(13 * scale, 0.06 * diameter, 18 * scale),
});

// The middle's height: what it's doing, the target and the room, with their line heights and gaps.
const middleHeight = (diameter: number, scale: number) => {
  const text = dialText(diameter, scale);

  return 1.2 * text.action + 4 * scale + text.target + 6 * scale + 1.2 * text.now;
};

/** Whether the steps fit the dial's open gap, beside each other and clear of the room's reading. */
const gapFits = (diameter: number, scale: number) => {
  const step = DIAL_PARTS.step * scale;
  const wide = 2 * step + DIAL_PARTS.stepGap * scale <= GAP_WIDTH * diameter;
  const middleBottom = diameter / 2 + middleHeight(diameter, scale) / 2;

  return wide && middleBottom + DIAL_PARTS.clear * scale <= DIAL_RATIO * diameter - step;
};

export type DialPlan = { diameter: number; steps: 'gap' | 'sides' | 'below'; footer: boolean };

const planFor = (width: number, height: number, scale: number): DialPlan => {
  const step = DIAL_PARTS.step * scale;
  const gap = DIAL_PARTS.stepGap * scale;
  const tall = height / DIAL_RATIO;
  const whole = Math.min(width, tall);

  if (gapFits(whole, scale)) return { diameter: whole, steps: 'gap', footer: true };

  const sides = Math.min(width - 2 * (step + gap), tall);
  const below = Math.min(width, (height - step - gap) / DIAL_RATIO);

  return sides >= below
    ? { diameter: sides, steps: 'sides', footer: true }
    : { diameter: below, steps: 'below', footer: true };
};

/**
 * How the dial card lays out at its size: the dial as wide as the space left by the title, the
 * modes and the footer allows; the steps in the dial's open gap when two fit there clear of the
 * room's reading, else beside the dial when there's room, else in a row under it. The footer
 * goes before the dial shrinks below 200 px.
 */
export const dialPlan = (size: CardSize, scale: number, footer: boolean) => {
  const card = cardPixels(size, scale);
  const part = (value: number) => value * scale;
  const width = card.width - 2 * part(DIAL_PARTS.padSide);

  const height =
    card.height -
    part(DIAL_PARTS.padTop + DIAL_PARTS.padBottom + DIAL_PARTS.title + DIAL_PARTS.modes);

  const withFooter = planFor(width, height - part(DIAL_PARTS.footer), scale);

  if (!footer) return { ...planFor(width, height, scale), footer: false };

  if (withFooter.diameter >= 200 * scale) return withFooter;

  const without = planFor(width, height, scale);

  return without.diameter > withFooter.diameter ? { ...without, footer: false } : withFooter;
};
