import { useMessageQuote } from '@/web/conversation/QuoteContext';

const ADD_RUN = 'Add a run: ';

/** The composer's text with the ask for one more run in front, kept once. */
const withAddRun = (content: string) =>
  content.startsWith(ADD_RUN) ? content : `${ADD_RUN}${content}`;

/**
 * Starts the owner's message asking for one more run, in front of whatever they had typed, with
 * the caret after it, since the agent proposes runs and the owner starts them.
 */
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
