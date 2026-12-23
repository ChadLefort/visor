import { glanceAt, lidAt } from '../dither/eye';
import type { Gaze } from '../dither/eye';

export const TALK_EYE = {
  phases: {
    calm: { glance: 1, scan: 0, glow: 0.4, voice: 0 },
    listening: { glance: 0.35, scan: 0, glow: 0.4, voice: 0.6 },
    thinking: { glance: 0, scan: 0.9, glow: 0.5, voice: 0 },
    speaking: { glance: 0.35, scan: 0, glow: 0.45, voice: 0.55 },
    still: { glance: 0, scan: 0, glow: 0.3, voice: 0 },
  },
  ease: 0.14,
  settled: 0.02,
  scanEvery: 2.8,
  rise: 0.4,
  fall: 0.12,
  dots: { crowd: 2.4, base: 0.6, fade: 0.15 },
} as const;

export type TalkPhase = keyof typeof TALK_EYE.phases;

export const talkEye = () => {
  const gaze: Gaze = { x: 0, y: 0 };

  const eye = {
    gaze,
    lid: 0,
    glow: TALK_EYE.phases.calm.glow as number,
    step: (phase: TalkPhase, level: number, t: number) => {
      const { glance, scan, glow, voice } = TALK_EYE.phases[phase];
      const wandered = glanceAt(t);
      const across = wandered.x * glance + Math.sin((t / TALK_EYE.scanEvery) * Math.PI * 2) * scan;
      const down = wandered.y * glance;
      const loud = glow + Math.min(1, level) * voice;

      gaze.x += (across - gaze.x) * TALK_EYE.ease;
      gaze.y += (down - gaze.y) * TALK_EYE.ease;

      if (Math.hypot(across - gaze.x, down - gaze.y) < TALK_EYE.settled) {
        gaze.x = across;
        gaze.y = down;
      }

      eye.lid = lidAt(t);
      eye.glow += (loud - eye.glow) * (loud > eye.glow ? TALK_EYE.rise : TALK_EYE.fall);
    },
    rest: (phase: TalkPhase) => {
      const { glow, voice } = TALK_EYE.phases[phase];

      gaze.x = 0;
      gaze.y = 0;
      eye.lid = 0;
      eye.glow = glow + voice / 2;
    },
  };

  return eye;
};

export const BREATH_EVERY = { listening: 2.6, speaking: 1.1 } as const;

export const breathAt = (every: number, t: number) => {
  const turn = (t / every) * Math.PI * 2;

  return 0.5 + 0.3 * Math.sin(turn) + 0.2 * Math.sin(turn * 2.7);
};
