import { use } from 'react';

import { UiPreferencesContext } from '../preferences/context';
import { MacHostContext } from '../responsive/mac-host';
import { useIsMobile } from '../responsive/useIsMobile';

const useHasKeyboard = () => {
  const mobile = useIsMobile();

  return use(MacHostContext) || !mobile;
};

export const useVimPreference = () => {
  const saved = use(UiPreferencesContext).vim;
  const keyboard = useHasKeyboard();

  return saved && keyboard;
};

export const useVimToggle = () => {
  const saved = use(UiPreferencesContext).vim;
  const { setVim } = use(UiPreferencesContext);
  const keyboard = useHasKeyboard();

  return keyboard ? () => setVim(!saved) : undefined;
};
