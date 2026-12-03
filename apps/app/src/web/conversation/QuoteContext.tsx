/* oxlint-disable react-doctor/only-export-components -- The context hook sits beside the provider. */
import { keptQuote } from '@visor/shared/composer/quote';
import { createContext, useContext, useRef, useState } from 'react';
import type { FC, ReactNode, RefObject } from 'react';

import type { ComposerField } from './composer/ComposerEditor';

type QuoteState = {
  quote?: string;
  select: (text: string) => void;
  clear: () => void;
  composer: RefObject<ComposerField | null>;
  focusComposer: () => void;
  write: (text: string) => void;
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
    setQuote(keptQuote(text));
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
