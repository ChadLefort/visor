import { foldsThinking, THINKING_FOLD } from '@visor/shared/chats/thinking';
import { Button } from '@visor/ui/controls/controls';
import { useState } from 'react';

import '../assets/thinking.css';

type ThinkingTraceProps = {
  text: string;
  streaming?: boolean;
};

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
