import { foldsThinking, THINKING_FOLD } from '@visor/shared/thinking';
import { Button } from '@visor/ui/controls';
import { useState } from 'react';

import '../assets/thinking.css';

type ThinkingTraceProps = {
  text: string;
  /** Still coming in, so it shows its latest lines rather than folding. */
  streaming?: boolean;
};

/** The model's thinking, in ghost text above what it goes on to say, labelled apart from the reply. */
export const ThinkingTrace = ({ text, streaming = false }: ThinkingTraceProps) => {
  const [open, setOpen] = useState(false);
  const folds = !streaming && foldsThinking(text);
  const folded = folds && !open;

  return (
    <div className="thinking-trace" role="group" aria-label="Thinking">
      <p
        className="thinking-trace-text"
        data-folded={folded ? '' : undefined}
        data-streaming={streaming ? '' : undefined}
        style={
          folded || streaming
            ? { WebkitLineClamp: THINKING_FOLD.lines, maxHeight: `${THINKING_FOLD.lines}lh` }
            : undefined
        }
      >
        {text}
      </p>
      {folds && (
        <Button className="thinking-trace-more" aria-expanded={open} onPress={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show all thinking'}
        </Button>
      )}
    </div>
  );
};
