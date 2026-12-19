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

const stepped = <T, F>(steps: (T & { ms: number })[], frame: (step: T) => F) => {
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
const SCAN = stepped(scanSteps(), ({ x }) => ({ x }));

// oxlint-disable-next-line visor/comments -- the startup screen is in the server's HTML, before any script runs
// The scan is CSS, so the startup screen's mascot looks around before the app's script runs.
export const SCAN_CSS = `@media (prefers-reduced-motion: no-preference){.mascot-scanning:not([data-awake='false']) .mascot-pupil{animation:mascot-scan ${SCAN.total}ms infinite}}
@keyframes mascot-scan{${SCAN.frames.map(({ offset, x }) => `${(offset * 100).toFixed(3)}%{translate:${String(x)}px 0;animation-timing-function:step-end}`).join('')}}`;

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

type Later = (run: () => void, ms: number) => void;

const timersOf = () => {
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const later: Later = (run, ms) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);

    timers.add(timer);
  };

  const clear = () => {
    for (const timer of timers) clearTimeout(timer);
  };

  return { later, clear };
};

type LifeParts = {
  mark: SVGSVGElement;
  eye: ReturnType<typeof eyeOf>;
  lid: Element | null;
  later: Later;
  look: (x: number, y: number) => void;
};

const livesOf = ({ mark, eye, lid, later, look }: LifeParts): Record<MascotState, () => void> => {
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

  const talking = () => {
    wander();
    blinking();
  };

  return { idle, listening: talking, speaking: talking, thinking: blinking, error: blinking };
};

export const liveMascot = (mark: SVGSVGElement, state: MascotState) => {
  const pupil = mark.querySelector('.mascot-pupil');
  const lid = mark.querySelector('.mascot-lid');
  const eye = eyeOf(() => pupil);

  return whileAwake(mark, () => {
    const timers = timersOf();
    let moved = false;

    const look = (x: number, y: number) => {
      moved = true;
      eye.look(x, y);
    };

    livesOf({ mark, eye, lid, later: timers.later, look })[state]();

    return () => {
      timers.clear();

      cancelAll(lid?.getAnimations() ?? []);

      dilate(mark, false);

      if (moved) eye.look(0, 0);
    };
  });
};
