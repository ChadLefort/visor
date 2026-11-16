import { useMessageQuote } from '@/web/conversation/QuoteContext';

const ADD_RUN = 'Add a run: ';

/**
 * Starts the owner's message asking for one more run, with the caret after it, since the agent
 * proposes runs and the owner starts them.
 */
export const useAddRun = (changeContent: (value: string) => void) => {
  const composer = useMessageQuote()?.composer;

  return () => {
    changeContent(ADD_RUN);
    // After the box shows its new text, as a closing menu or sheet hands focus back a frame later.
    requestAnimationFrame(() => {
      const field = composer?.current;

      field?.focus();
      field?.setSelectionRange(ADD_RUN.length, ADD_RUN.length);
    });
  };
};
