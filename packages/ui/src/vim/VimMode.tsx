import type { FC } from 'react';

import './assets/vim.css';

const LABELS = {
  normal: 'NORMAL',
  insert: 'INSERT',
  visual: 'VISUAL',
  'visual-line': 'V-LINE',
  search: 'SEARCH',
  command: 'COMMAND',
} as const;

export type VimModeName = keyof typeof LABELS;

/** The current Vim mode, styled like the composer's. */
export const VimMode: FC<{ mode?: VimModeName }> = ({ mode }) =>
  mode && (
    <span className="vim-mode" data-mode={mode}>
      {LABELS[mode]}
    </span>
  );
