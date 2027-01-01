import { useEffect, useRef, useState } from 'react';

const WHOLE = 0.99;

const pixels = (length: string) => Number.parseFloat(length) || 0;

export const useStuck = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const pane = element.closest('.pane.app-shell > .main-content');
    const padding = pane ? pixels(getComputedStyle(pane).paddingTop) : 0;
    const top = padding + pixels(getComputedStyle(element).top);

    const observer = new IntersectionObserver(
      ([entry]) => setStuck(Boolean(entry && entry.intersectionRatio < WHOLE)),
      { root: pane, rootMargin: `${-(top + 1)}px 0px 0px 0px`, threshold: WHOLE },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return { ref, stuck };
};
