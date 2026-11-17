import { useEffect, useRef } from 'react';

type Focus = { id: string } | { index: number };

/**
 * Focus after a change from the keyboard or the picked card's panel: a card that moved in reading
 * order keeps it wherever the move left its element, and a removed one passes it to the card that
 * took its place, else the one before. `order` is the cards' ids, one per line.
 */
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
