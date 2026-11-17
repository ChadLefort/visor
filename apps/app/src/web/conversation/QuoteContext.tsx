/* oxlint-disable react-doctor/only-export-components -- The context hook and quote helper sit beside the provider. */
import {
  createContext,
  type FC,
  type ReactNode,
  type RefObject,
  useContext,
  useRef,
  useState,
} from 'react';

import type { ComposerField } from './composer/ComposerEditor';

const MAX_QUOTE_LENGTH = 4000;

type QuoteState = {
  quote?: string;
  select: (text: string) => void;
  clear: () => void;
  composer: RefObject<ComposerField | null>;
  /** Moves into the composer once a closing menu has put focus back where it was. */
  focusComposer: () => void;
  /** Puts words in front of the composer's draft without sending them, like a report's Fix. */
  write: (text: string) => void;
  /** The composer's draft takes what `write` sends; returns the way to stop. */
  onWrite: (writer: Writer) => () => void;
};

type Writer = (text: string) => void;

const QuoteContext = createContext<QuoteState | undefined>(undefined);

export const QuoteProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [quote, setQuote] = useState<string>();
  const composer = useRef<ComposerField>(null);
  const writers = useRef(new Set<Writer>());

  // A menu that closes, the phone's sheet included, restores focus a frame later, and a sheet
  // holds focus until then, so the composer takes it after that.
  const focusComposer = () => requestAnimationFrame(() => composer.current?.focus());

  const write = (text: string) => {
    for (const writer of writers.current) writer(text);

    focusComposer();
  };

  const onWrite = (writer: Writer) => {
    writers.current.add(writer);

    return () => {
      writers.current.delete(writer);
    };
  };

  const select = (text: string) => {
    setQuote(text.slice(0, MAX_QUOTE_LENGTH));
    focusComposer();
  };

  return (
    <QuoteContext
      value={{
        quote,
        select,
        clear: () => setQuote(undefined),
        composer,
        focusComposer,
        write,
        onWrite,
      }}
    >
      {children}
    </QuoteContext>
  );
};

export const useMessageQuote = () => useContext(QuoteContext);

export const quotedMessage = (quote: string, content: string) =>
  `${quote
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}\n\n${content}`;
