import { glowDot } from '../dither/glow';
import { clamp } from '../dither/grid';
import { TALK_EYE } from './talk-eye';

export interface TalkDot {
  x: number;
  y: number;
  needs: number;
  strength: number;
}

export const talkDots = (cells: number, radius: number, reach: number) => {
  const middle = (cells - 1) / 2;
  const eye = { x: middle, y: middle, radius, span: radius * reach };
  const dots: TalkDot[] = [];

  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const away = Math.hypot(x - middle, y - middle);

      if (away <= radius || away >= eye.span) continue;

      const { needs, strength } = glowDot(x, y, eye);
      const shows = needs / TALK_EYE.dots.crowd;

      if (shows < 1) dots.push({ x, y, needs: shows, strength });
    }
  }

  return dots;
};

export const talkDotLight = ({ needs, strength }: TalkDot, glow: number) =>
  Math.min(1, strength * (TALK_EYE.dots.base + glow)) * clamp((glow - needs) / TALK_EYE.dots.fade);
