import { useRenderer } from '@opentui/react';

import { useChatStore } from '../screen/store';

export const useQuote = () => {
  const renderer = useRenderer();
  const store = useChatStore();

  return (whole: string) => {
    const text = renderer.getSelection()?.getSelectedText().trim() || whole;
    const { key, quote, write } = store.getState();

    if (!text || key === undefined) return;

    quote(key, text);
    renderer.clearSelection();
    write();
  };
};
