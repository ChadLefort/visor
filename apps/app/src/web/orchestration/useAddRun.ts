import { ADD_RUN } from '@visor/shared/workflow/orchestration';
import { withAddRun } from '@visor/shared/workflow/runs';

import { useMessageQuote } from '~/web/conversation/QuoteContext';

export const useAddRun = (content: string, changeContent: (value: string) => void) => {
  const composer = useMessageQuote()?.composer;

  return () => {
    changeContent(withAddRun(content));
    // After the box shows its new text, as a closing menu or sheet hands focus back a frame later.
    requestAnimationFrame(() => {
      const field = composer?.current;

      field?.focus();
      field?.setSelectionRange(ADD_RUN.length, ADD_RUN.length);
    });
  };
};
