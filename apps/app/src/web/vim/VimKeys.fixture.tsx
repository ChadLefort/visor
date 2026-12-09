import { setVimMode } from '~/web/keys/vim-mode.fixture';

import { useVimNavigation } from './useVimNavigation';

Object.assign(window, { vimMode: setVimMode });

export const VimKeys = () => {
  useVimNavigation();

  return null;
};
