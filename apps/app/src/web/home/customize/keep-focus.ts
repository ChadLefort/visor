import { useEffect, useRef } from 'react';

type Focus = { id: string } | { index: number };

export const useKeepFocus = (order: string) => {
  const next = useRef<Focus>(undefined);

  useEffect(() => {
    const wanted = next.current;

    next.current = undefined;

    if (!wanted) return;

    const ids = order ? order.split('\n') : [];
    const id = 'id' in wanted ? wanted.id : (ids[wanted.index] ?? ids[wanted.index - 1]);

    const card = id && document.querySelector<HTMLElement>(`[data-home-card="${CSS.escape(id)}"]`);

    if (card && document.activeElement !== card) card.focus();
  }, [order]);

  return (focus: Focus) => {
    next.current = focus;
  };
};
