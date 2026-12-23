import { eyePixels, pixelOf } from '@visor/brand/dither/eye-pixels';
import { sentinelInks } from '@visor/brand/dither/inks';
import type { Color } from '@visor/brand/dither/inks';
import { BREATH_EVERY, breathAt, TALK_EYE, talkEye } from '@visor/brand/talk-eye';
import type { TalkPhase } from '@visor/brand/talk-eye';
import { talkDotLight, talkDots } from '@visor/brand/talk-eye/dots';
import type { FrameVoice } from '@visor/frame-shared/wire/frame';

// oxlint-disable-next-line visor/comments -- browsers hand out frames a little early or late
// A little under 1/30 s, so a frame that comes a hair early on a 60 Hz screen still counts.
const FRAME_MS = 30;

const PHASES = {
  idle: 'still',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
} as const satisfies Record<FrameVoice['phase'], TalkPhase>;

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

const colorOf = (style: CSSStyleDeclaration, name: string): Color => {
  const hex = style.getPropertyValue(name).trim();

  return [channel(hex, 1), channel(hex, 3), channel(hex, 5)];
};

const inksOf = (night: boolean) => {
  const style = getComputedStyle(document.documentElement);

  return sentinelInks({
    page: colorOf(style, night ? '--night' : '--bg-solid'),
    text: colorOf(style, night ? '--night-text' : '--text'),
    dim: colorOf(style, '--dim'),
    accent: colorOf(style, night ? '--night-accent' : '--accent'),
  });
};

const surface = (canvas: HTMLCanvasElement) => {
  const image = new ImageData(canvas.width, canvas.height);
  const context = canvas.getContext('2d');

  return {
    pixels: new Uint32Array(image.data.buffer),
    show: () => context?.putImageData(image, 0, 0),
  };
};

type VoiceEyeOptions = {
  eye: HTMLCanvasElement;
  glow: HTMLCanvasElement;
  night: boolean;
  radius: number;
  reach: number;
};

export const voiceEye = ({ eye, glow, night, radius, reach }: VoiceEyeOptions) => {
  const inks = inksOf(night);
  const mark = surface(eye);
  const halo = surface(glow);
  const paint = eyePixels(mark.pixels, eye.width, inks);
  const dots = talkDots(glow.width, radius, reach);
  const ink = pixelOf(inks.accent, 0);
  const state = talkEye();
  let shown: FrameVoice['phase'] = 'idle';
  let frame = 0;
  let last = 0;

  const draw = (t: number) => {
    paint(state.gaze, t);
    mark.show();

    for (const dot of dots) {
      const alpha = Math.round(talkDotLight(dot, state.glow) * 255);

      halo.pixels[dot.y * glow.width + dot.x] = (ink | (alpha << 24)) >>> 0;
    }

    halo.show();
  };

  const settled = () =>
    shown === 'idle' &&
    state.lid === 0 &&
    state.gaze.x === 0 &&
    state.gaze.y === 0 &&
    state.glow - TALK_EYE.phases.still.glow < 0.01;

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);

    if (now - last < FRAME_MS) return;

    last = now;

    const t = now / 1000;

    state.step(
      PHASES[shown],
      shown === 'listening' || shown === 'speaking' ? breathAt(BREATH_EVERY[shown], t) : 0,
      t,
    );
    draw(t);

    if (settled()) stop();
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const turn = (phase: FrameVoice['phase']) => {
    shown = phase;

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      state.rest(PHASES[phase]);
      draw(1);
    } else if (!frame) {
      frame = requestAnimationFrame(tick);
    }
  };

  return { turn, stop };
};
