import { useLayoutEffect, useRef, useState } from 'react';

/** The size of the box the ref is on, read before the first paint and on resizes. */
export const useBoxSize = () => {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const node = box.current;

    if (!node) return;

    const read = () => {
      const { width, height } = node.getBoundingClientRect();

      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };

    read();

    if (typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(read);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return [size, box] as const;
};
