import { matchesAction } from '@visor/ui/keys/keymap';
import { deepActiveElement, pressMotion } from '@visor/ui/vim/keys';
import { createMotionReader } from '@visor/ui/vim/motions';
import { useVimPreference } from '@visor/ui/vim/preference';
import { type KeyboardEvent, type RefObject, useState } from 'react';

type SymbolKeys = {
  query: string;
  setQuery: (next: string | ((query: string) => string)) => void;
  goFirst: () => void;
  leave: () => void;
  field: RefObject<HTMLInputElement | null>;
  list: RefObject<HTMLDivElement | null>;
};

const claim = (event: KeyboardEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

// What a key does in the filter, which keeps all its typing.
const filterKey = (event: KeyboardEvent, { query, setQuery, goFirst, leave, list }: SymbolKeys) => {
  if (event.key === 'Escape') {
    claim(event);

    if (query) setQuery('');
    else leave();
  } else if (event.key === 'Enter') {
    claim(event);
    goFirst();
  } else if (event.key === 'ArrowDown' || matchesAction(event, 'picker.next')) {
    claim(event);
    list.current?.querySelector<HTMLElement>('[role="row"]')?.focus();
  }
};

type MotionReader = ReturnType<typeof createMotionReader>;

// Whether Vim's motions took it, as the file tree has them.
const motionKey = (event: KeyboardEvent, readMotion?: MotionReader) => {
  const motion = readMotion?.(event.nativeEvent);

  if (!motion) return false;

  claim(event);

  if (motion !== 'pending') pressMotion(deepActiveElement, motion);

  return true;
};

const isPlainCharacter = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
  key.length === 1 && key !== ' ' && !ctrlKey && !metaKey && !altKey;

// `/` goes to the filter, and whatever else is typed starts one.
const listKey = (event: KeyboardEvent, keys: SymbolKeys, readMotion?: MotionReader) => {
  if (event.key === 'Escape') {
    claim(event);
    keys.leave();

    return;
  }

  if ((event.key !== '/' && motionKey(event, readMotion)) || !isPlainCharacter(event)) return;

  claim(event);

  if (event.key !== '/') keys.setQuery((query) => `${query}${event.key}`);

  keys.field.current?.focus();
};

/** What keys do in the panel, ahead of the tree's own. Its Vim keys only with Vim on. */
export const useSymbolKeys = (keys: SymbolKeys) => {
  const vim = useVimPreference();
  const [readMotion] = useState(createMotionReader);

  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (event.target === keys.field.current) filterKey(event, keys);
    else listKey(event, keys, vim ? readMotion : undefined);
  };
};
