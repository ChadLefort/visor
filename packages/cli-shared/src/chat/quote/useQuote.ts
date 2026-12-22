import { useRenderer } from '@opentui/react';

import { useChatStore } from '../screen/store';
import { quotable } from '../transcript/quotable';
import type { TranscriptRow } from '../transcript/transcript-rows';

export const useQuote = () => {
  const renderer = useRenderer();
  const store = useChatStore();

  return (row?: TranscriptRow) => {
    const whole = row?.type === 'message' ? quotable(row.message) : '';
    const text = renderer.getSelection()?.getSelectedText().trim() || whole;
    const { key, quote, write } = store.getState();

    if (!text || key === undefined) return;

    quote(key, text);
    renderer.clearSelection();
    write();
  };
};
