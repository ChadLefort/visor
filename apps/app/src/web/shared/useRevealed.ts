import { useState } from 'react';

/**
 * Whether `shown` has turned on since the component mounted, so a panel animates when the owner
 * shows it, not on the page's first paint.
 */
export const useRevealed = (shown: boolean) => {
  const [last, setLast] = useState(shown);
  const [revealed, setRevealed] = useState(false);

  if (last !== shown) {
    setLast(shown);

    if (shown) setRevealed(true);
  }

  return revealed;
};
