import type { RefObject } from 'react';
import { useEffect, useState } from 'react';

const MOST_AWAY = 4;
const NEAR = '400px';

export const createOpenPages = () => {
  const away = new Map<Element, () => void>();

  return {
    left: (element: Element, close: () => void) => {
      away.set(element, close);

      const [oldest] = away.size > MOST_AWAY ? away : [];

      if (!oldest) return;

      away.delete(oldest[0]);
      oldest[1]();
    },
    back: (element: Element) => {
      away.delete(element);
    },
  };
};

export type OpenPages = ReturnType<typeof createOpenPages>;

export const useOpenPage = (box: RefObject<Element | null>, pages: OpenPages) => {
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = box.current;

    if (!element) return;

    let shown = false;

    const watch = new IntersectionObserver(
      (changes) => {
        const near = changes.at(-1)?.isIntersecting === true;

        setNear(near);

        if (near) {
          shown = true;
          pages.back(element);
          setOpen(true);
        } else if (shown) {
          pages.left(element, () => {
            shown = false;
            setOpen(false);
          });
        }
      },
      { rootMargin: NEAR, scrollMargin: NEAR },
    );

    watch.observe(element);

    return () => {
      watch.disconnect();
      pages.back(element);
    };
  }, [box, pages]);

  return { open, near };
};
