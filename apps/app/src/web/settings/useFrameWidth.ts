import { useLayoutEffect, useRef, useState } from 'react';

/** The width the canvas has to lay the rail out in, read before the first paint and on resizes. */
export const useFrameWidth = () => {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const node = frame.current;

    if (!node) return;

    const read = () => setWidth(node.getBoundingClientRect().width);

    read();

    if (typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(read);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return [width, frame] as const;
};
