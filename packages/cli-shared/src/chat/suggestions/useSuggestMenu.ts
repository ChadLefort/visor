import { useState } from 'react';

import { suggestionsFor } from './suggestions';
import type { Suggestion, SuggestionSources } from './suggestions';

type SuggestMenuOptions = {
  text: string;
  cursor: number;
  sources: SuggestionSources;
  onPick: (suggestion: Suggestion) => void;
};

export const useSuggestMenu = ({ text, cursor, sources, onPick }: SuggestMenuOptions) => {
  const [menu, setMenu] = useState({ text: '', selected: 0, closed: false });

  const current = menu.text === text ? menu : { text, selected: 0, closed: false };
  const items = current.closed ? [] : suggestionsFor(text, cursor, sources);
  const selected = Math.min(current.selected, Math.max(0, items.length - 1));

  const onKey = (key: string) => {
    const item = items[selected];

    if (!item) return false;

    const move = (by: number) => {
      const next = Math.min(items.length - 1, Math.max(0, selected + by));

      setMenu({ text, selected: next, closed: false });
    };

    if (key === 'down' || key === 'ctrl+n') move(1);
    else if (key === 'up') move(-1);
    else if (key === 'escape') setMenu({ text, selected, closed: true });
    else if (key === 'return' || key === 'tab') onPick(item);
    else return false;

    return true;
  };

  return { items, selected, onKey };
};
