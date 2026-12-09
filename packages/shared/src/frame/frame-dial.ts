import type { FrameEntity } from './frame';
import { cardBox } from './frame-cards';
import type { CardSize } from './frame-cards';
import { dialText } from './frame-dial-text';
import { humanize } from './frame-entity-text';

export const DIAL = { width: 200, height: 181, cx: 100, cy: 100, r: 80 } as const;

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

export const dialPaths = (target: number, range: { min: number; max: number }, mode: string) => {
  const share = Math.max(0, Math.min(1, (target - range.min) / (range.max - range.min || 1)));

  return {
    track: arc(0, 1),
    heat: mode === 'heat' || mode === 'heat_cool' ? arc(0, share) : undefined,
    cool: mode === 'cool' || mode === 'heat_cool' ? arc(share, 1) : undefined,
    knob: point(START + share * SWEEP),
  };
};

const MARGIN = 8;

export const cardPixels = (size: CardSize, scale: number) => {
  const box = cardBox(size);

  return {
    width: box.width + 2 * MARGIN - 2 * MARGIN * scale,
    height: box.height + 2 * MARGIN - 2 * MARGIN * scale,
  };
};

// oxlint-disable-next-line visor/comments -- must match frame cards.css layout
// Mirrors the scale-1 layout dimensions in the frame's cards/cards.css.
const DIAL_PARTS = {
  padTop: 14,
  padSide: 18,
  padBottom: 12,
  title: 48,
  modes: 12 + 56,
  footer: 12 + 22,
  step: 56,
  stepGap: 16,
  clear: 8,
} as const;

const DIAL_RATIO = DIAL.height / DIAL.width;

const GAP_WIDTH = (2 * DIAL.r * Math.SQRT1_2 - 12) / DIAL.width;

const middleHeight = (diameter: number, scale: number) => {
  const text = dialText(diameter, scale);

  return 1.2 * text.action + 4 * scale + text.target + 6 * scale + 1.2 * text.now;
};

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

type Footed = Pick<FrameEntity, 'fanMode' | 'preset' | 'humidity'>;

export const dialFooter = ({ fanMode, preset, humidity }: Footed) =>
  [
    fanMode ? `Fan ${humanize(fanMode).toLowerCase()}` : undefined,
    preset ? humanize(preset) : undefined,
    humidity === undefined ? undefined : `${Math.round(humidity)}% humidity`,
  ].filter((item) => item !== undefined);

export const DIAL_PLAN_CASES: readonly {
  size: CardSize;
  scale: number;
  footer: boolean;
  shows: DialPlan;
}[] = [
  {
    size: { w: 6, h: 9 },
    scale: 1,
    footer: true,
    shows: { diameter: 428, steps: 'gap', footer: true },
  },
  {
    size: { w: 7, h: 6 },
    scale: 1,
    footer: true,
    shows: { diameter: 318.23, steps: 'sides', footer: true },
  },
  {
    size: { w: 5, h: 9 },
    scale: 1,
    footer: true,
    shows: { diameter: 348, steps: 'below', footer: true },
  },
  {
    size: { w: 5, h: 4 },
    scale: 1,
    footer: true,
    shows: { diameter: 179.01, steps: 'sides', footer: false },
  },
  {
    size: { w: 5, h: 5 },
    scale: 1.2,
    footer: true,
    shows: { diameter: 164.8, steps: 'sides', footer: true },
  },
  {
    size: { w: 5, h: 4 },
    scale: 1,
    footer: false,
    shows: { diameter: 179.01, steps: 'sides', footer: false },
  },
];
