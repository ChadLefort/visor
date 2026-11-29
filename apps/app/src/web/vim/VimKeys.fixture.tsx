import { setVimMode } from '~/web/keys/vim-preference';

import { useVimNavigation } from './useVimNavigation';

Object.assign(window, { vimMode: setVimMode });

export const VimKeys = () => {
  useVimNavigation();

  return null;
};
