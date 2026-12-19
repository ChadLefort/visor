import { stillness } from './mascot-eye';

export const whileAwake = (element: Element, live: () => () => void) => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let onscreen = false;
  let stop: (() => void) | undefined;

  const wake = () => {
    const awake = onscreen && document.visibilityState === 'visible' && !stillness();

    element.setAttribute('data-awake', String(awake));

    if (awake && !stop) {
      stop = live();
    } else if (!awake && stop) {
      stop();
      stop = undefined;
    }
  };

  const seen = new IntersectionObserver((entries) => {
    onscreen = entries.at(-1)?.isIntersecting ?? false;
    wake();
  });

  seen.observe(element);
  document.addEventListener('visibilitychange', wake);
  reduced.addEventListener('change', wake);

  return () => {
    seen.disconnect();
    document.removeEventListener('visibilitychange', wake);
    reduced.removeEventListener('change', wake);
    onscreen = false;
    wake();
  };
};
