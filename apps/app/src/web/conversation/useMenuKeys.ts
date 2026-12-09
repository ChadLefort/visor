import { matchesAction } from '@visor/ui/keys/keymap';
import { useState } from 'react';

type MenuKeysOptions = {
  open: boolean;
  count: number;
  choose: (index: number) => void;
  dismiss: () => void;
};

export const useMenuKeys = ({ open, count, choose, dismiss }: MenuKeysOptions) => {
  const [highlighted, setHighlighted] = useState(0);
  const activeIndex = Math.min(highlighted, count - 1);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open || event.isComposing) return false;

    const bare = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
    const next = (bare && event.key === 'ArrowDown') || matchesAction(event, 'picker.next');
    const previous = (bare && event.key === 'ArrowUp') || matchesAction(event, 'picker.previous');

    if (next || previous) {
      setHighlighted((index) => {
        if (!count) return 0;

        return (Math.min(index, count - 1) + (next ? 1 : -1) + count) % count;
      });
    } else if ((bare && event.key === 'Escape') || matchesAction(event, 'picker.close')) {
      dismiss();
    } else if (bare && (event.key === 'Enter' || event.key === 'Tab')) {
      if (activeIndex >= 0) choose(activeIndex);
    } else return false;

    event.preventDefault();

    return true;
  };

  return { activeIndex, onKeyDown, setHighlighted };
};
