import { type RefObject, useEffect, useState } from 'react';

import { type Look, lookToward } from '../mascot-look';

export const useWatchPointer = (box: RefObject<Element | null>, enabled: boolean) => {
  const [look, setLook] = useState<Look>();

  useEffect(() => {
    if (!enabled) return;

    const move = (event: PointerEvent) => {
      const rect = box.current?.getBoundingClientRect();

      if (!rect) return;

      const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      const next = lookToward(centre, { x: event.clientX, y: event.clientY });

      setLook((prev) => (prev?.x === next.x && prev.y === next.y ? prev : next));
    };

    addEventListener('pointermove', move, { passive: true });

    return () => removeEventListener('pointermove', move);
  }, [box, enabled]);

  return look;
};
