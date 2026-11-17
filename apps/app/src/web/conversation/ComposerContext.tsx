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

/** The conversation's composer, for what reaches into it from elsewhere, and the text it quotes. */
type ComposerHandle = {
  field: RefObject<ComposerField | null>;
  /**
   * Moves into the composer once a closing menu has put focus back where it was, with the caret at
   * `caret` when given.
   */
  focus: (caret?: number) => void;
  quote?: string;
  select: (text: string) => void;
  clear: () => void;
};

const ComposerContext = createContext<ComposerHandle | undefined>(undefined);

export const ComposerProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [quote, setQuote] = useState<string>();
  const field = useRef<ComposerField>(null);

  // A menu that closes, the phone's sheet included, restores focus a frame later, and a sheet
  // holds focus until then, so the composer takes it after that, once text just set shows too.
  const focus = (caret?: number) =>
    requestAnimationFrame(() => {
      field.current?.focus();

      if (caret !== undefined) field.current?.setSelectionRange(caret, caret);
    });

  const select = (text: string) => {
    setQuote(text.slice(0, MAX_QUOTE_LENGTH));
    focus();
  };

  return (
    <ComposerContext value={{ field, focus, quote, select, clear: () => setQuote(undefined) }}>
      {children}
    </ComposerContext>
  );
};

export const useComposerHandle = () => useContext(ComposerContext);

export const quotedMessage = (quote: string, content: string) =>
  `${quote
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}\n\n${content}`;
