import type { FC } from 'react';

import { vimModeLabel } from './vim-modes';
import type { VimModeName } from './vim-modes';
import './assets/vim.css';

export const VimMode: FC<{ mode?: VimModeName }> = ({ mode }) =>
  mode && (
    <span className="vim-mode" data-mode={mode}>
      {vimModeLabel(mode)}
    </span>
  );
