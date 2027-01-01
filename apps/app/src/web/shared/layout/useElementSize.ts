import { useLayoutEffect, useRef, useState } from 'react';

export const useElementSize = <T extends HTMLElement = HTMLDivElement>() => {
  const element = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const node = element.current;

    if (!node) return;

    const read = () => {
      const { width, height } = node.getBoundingClientRect();

      setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
    };

    read();

    if (typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(read);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return [size, element] as const;
};
