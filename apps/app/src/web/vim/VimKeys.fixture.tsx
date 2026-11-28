import { setVimMode } from '~/web/keys/vim-preference';

import { useVimNavigation } from './useVimNavigation';

Object.assign(window, { vimMode: setVimMode });

/** The app's Vim keys in a page fixture; a test turns Vim mode on with `window.vimMode(true)`. */
export const VimKeys = () => {
  useVimNavigation();

  return null;
};
