import { useState } from 'react';

/**
 * A text filter kept in the address. The router commits a new address a few ticks after each
 * keystroke, so a field bound to it would jump its caret to the end; the field shows what was
 * typed and the address follows.
 */
export const useTypedFilter = (saved: string, save: (next: string) => void) => {
  const [text, setText] = useState(saved);

  return {
    text,
    change: (next: string) => {
      setText(next);
      save(next);
    },
  };
};
