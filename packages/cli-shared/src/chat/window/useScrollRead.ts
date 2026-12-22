import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useEffectEvent } from 'react';
import type { RefObject } from 'react';

export type MoreToRead = {
  more: boolean;
  loading: boolean;
  error: Error | null;
  show: () => void;
};

type ScrollReadOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  source?: MoreToRead;
  isNear: (view: ScrollBoxRenderable) => boolean;
};

export const useScrollRead = ({ box, source, isNear }: ScrollReadOptions) => {
  const idle = Boolean(source?.more && !source.loading && !source.error);

  const readNear = useEffectEvent(() => {
    const view = box.current;

    if (view && idle && isNear(view)) source?.show();
  });

  useEffect(() => {
    const view = box.current;

    if (!view || !idle) return;

    view.afterLayout(readNear);
    view.verticalScrollBar.on('change', readNear);

    return () => {
      view.verticalScrollBar.off('change', readNear);
    };
  }, [box, idle]);
};

export const nearTop = ({ scrollTop, viewport }: ScrollBoxRenderable) =>
  scrollTop < viewport.height;

export const nearEnd = ({ scrollTop, scrollHeight, viewport }: ScrollBoxRenderable) =>
  scrollTop + 2 * viewport.height > scrollHeight;
