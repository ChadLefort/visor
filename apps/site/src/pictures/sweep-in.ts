import { shareAt, uncoverer } from './uncover';

export const sweepIn = (
  canvas: HTMLCanvasElement,
  picture: HTMLImageElement | HTMLVideoElement,
  ready: () => Promise<unknown>,
  done: () => void,
) => {
  let stopped = false;
  let frame = 0;

  const start = async () => {
    await ready();

    if (stopped) return;

    const uncover = uncoverer(canvas, picture);
    const began = performance.now();

    frame = requestAnimationFrame(function tick(now) {
      const share = shareAt((now - began) / 1000);

      uncover(share);

      if (share < 1) frame = requestAnimationFrame(tick);
      else done();
    });
  };

  frame = requestAnimationFrame(() => {
    start().catch(() => {
      if (!stopped) done();
    });
  });

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
  };
};
