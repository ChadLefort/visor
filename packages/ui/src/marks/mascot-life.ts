import {
  between,
  blinkFrames,
  DILATE_MS,
  GLANCE,
  IDLE,
  lidAt,
  scanSteps,
  TALK_BLINK_MS,
  WANDER,
} from '@visor/brand/mascot-life';

import { whileAwake } from './awake';
import { eyeOf } from './mascot-eye';

export type MascotState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

const stepped = <T>(steps: (T & { ms: number })[], frame: (step: T) => Keyframe) => {
  const total = steps.reduce((sum, { ms }) => sum + ms, 0);
  let at = 0;

  return {
    total,
    frames: steps.map((step) => {
      const keyframe = { ...frame(step), offset: at / total, easing: 'step-end' };

      at += step.ms;

      return keyframe;
    }),
  };
};

const BLINK = stepped(blinkFrames(), ({ lid }) => ({ transform: lidAt(lid) }));
const SCAN = stepped(scanSteps(), ({ x }) => ({ translate: `${x}px 0` }));

export const cancelAll = (animations: (Animation | undefined)[]) => {
  for (const animation of animations) {
    // oxlint-disable-next-line visor/comments -- Web Animations rejects finished on cancel
    // Cancelling rejects `finished`, which nothing here waits on.
    animation?.finished.catch(() => {});
    animation?.cancel();
  }
};

export const dilate = (mark: SVGSVGElement, wide: boolean) =>
  mark.toggleAttribute('data-dilated', wide);

export const liveMascot = (mark: SVGSVGElement, state: MascotState) => {
  const pupil = mark.querySelector('.mascot-pupil');
  const lid = mark.querySelector('.mascot-lid');
  const eye = eyeOf(() => pupil);

  return whileAwake(mark, () => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let moved = false;

    const later = (run: () => void, ms: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        run();
      }, ms);

      timers.add(timer);
    };

    const look = (x: number, y: number) => {
      moved = true;
      eye.look(x, y);
    };

    const blink = (then: () => void) => {
      lid?.animate(BLINK.frames, BLINK.total);
      later(then, BLINK.total);
    };

    const glance = (then: () => void) => {
      if (!eye.centred()) return then();

      look(between(GLANCE.x), between(GLANCE.y));
      later(() => {
        eye.look(0, 0);
        then();
      }, between(GLANCE.holdMs));
    };

    const widen = (then: () => void) => {
      dilate(mark, true);
      later(() => {
        dilate(mark, false);
        then();
      }, DILATE_MS);
    };

    const idle = () =>
      later(() => {
        const roll = between([0, 9]);
        const { blink: blinks, glance: glances } = IDLE.odds;

        if (roll < blinks) blink(idle);
        else if (roll < blinks + glances) glance(idle);
        else widen(idle);
      }, between(IDLE.everyMs));

    const blinking = () => later(() => blink(blinking), between(TALK_BLINK_MS));

    const wander = () => {
      look(between(WANDER.x), between(WANDER.y));
      later(wander, between(WANDER.everyMs));
    };

    // oxlint-disable-next-line visor/comments -- startup screens replace one another mid-scan
    // Every scan keeps the page's time, so a loader that replaces another carries on its look.
    const scan = () => {
      const scanning = pupil?.animate(SCAN.frames, { duration: SCAN.total, iterations: Infinity });

      if (scanning) scanning.startTime = 0;
    };

    const LIVES: Record<MascotState, () => void> = {
      idle,
      listening: () => {
        wander();
        blinking();
      },
      speaking: () => {
        wander();
        blinking();
      },
      thinking: () => {
        scan();
        blinking();
      },
      error: blinking,
    };

    LIVES[state]();

    return () => {
      for (const timer of timers) clearTimeout(timer);

      cancelAll([...(lid?.getAnimations() ?? []), ...(pupil?.getAnimations() ?? [])]);

      dilate(mark, false);

      if (moved) eye.look(0, 0);
    };
  });
};
