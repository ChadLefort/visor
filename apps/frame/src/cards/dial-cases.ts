import type { CardSize } from '@visor/shared/frame/frame-cards';

import type { DialPlan } from './dial';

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

export const DIAL_TEXT_CASES: readonly {
  diameter: number;
  scale: number;
  shows: { action: number; target: number; now: number };
}[] = [
  { diameter: 400, scale: 1, shows: { action: 22, target: 112, now: 18 } },
  { diameter: 150, scale: 1, shows: { action: 14, target: 42, now: 13 } },
];
