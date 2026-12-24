const FLIGHT = { duration: 420, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' };

const splashes = new Set<Element>();
let left: DOMRect | undefined;
let waiting: Animation | undefined;

export const showSplashEye = (eye: Element) => {
  splashes.add(eye);

  return () => {
    splashes.delete(eye);

    if (splashes.size) return;

    waiting?.play();
    waiting = undefined;
    left = eye.getBoundingClientRect();
    requestAnimationFrame(() => {
      left = undefined;
    });
  };
};

export const flyFromSplash = (stand: HTMLElement) => {
  const [splash] = splashes;
  const from = splash?.getBoundingClientRect() ?? left;
  const to = stand.getBoundingClientRect();

  if (!from?.width || !to.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const across = from.x + from.width / 2 - (to.x + to.width / 2);
  const down = from.y + from.height / 2 - (to.y + to.height / 2);

  const flight = stand.animate(
    [
      { transform: `translate(${across}px, ${down}px) scale(${from.width / to.width})` },
      { transform: 'none' },
    ],
    FLIGHT,
  );

  if (!splash) return;

  flight.pause();
  waiting = flight;
};
