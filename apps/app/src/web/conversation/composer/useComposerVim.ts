import { useFieldVim } from '@visor/editor/vim/useFieldVim';
import type { RefObject } from 'react';

import type { ScrollAction } from '../scroll-keys';
import type { ComposerField } from './ComposerEditor';

type ComposerVimOptions = {
  enabled: boolean;
  field: RefObject<ComposerField | null>;
  onSubmit: () => void;
  onScroll?: (action: ScrollAction) => void;
  /** Escape in normal mode with nothing half typed, which leaves for the conversation. */
  onLeave: () => void;
};

/**
 * Vim in the composer, the file editor's own, loaded once it's on. It starts in insert mode, and
 * returns the mode and what's half typed for the toolbar and the leader keys.
 */
export const useComposerVim = ({
  enabled,
  field,
  onSubmit,
  onScroll,
  onLeave,
}: ComposerVimOptions) => {
  // Normal mode's keys that act on the composer and the conversation rather than the text.
  const vim = useFieldVim(enabled, {
    '<CR>': onSubmit,
    '<C-d>': () => onScroll?.('scroll-half-down'),
    '<C-u>': () => onScroll?.('scroll-half-up'),
    '<C-f>': () => onScroll?.('scroll-page-down'),
    '<C-b>': () => onScroll?.('scroll-page-up'),
    '<Esc>': onLeave,
  });

  return {
    ...vim,
    insert: () => {
      field.current?.focus();
      vim.insert();
    },
    /** Back to insert mode for the next message. */
    reset: vim.insert,
  };
};
