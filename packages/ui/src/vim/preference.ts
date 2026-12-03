import { use } from 'react';

import { UiPreferencesContext } from '../preferences/context';
import { useIsMobile } from '../responsive/useIsMobile';

export const useVimPreference = () => {
  const saved = use(UiPreferencesContext).vim;
  const mobile = useIsMobile();

  return saved && !mobile;
};

export const useVimToggle = () => {
  const saved = use(UiPreferencesContext).vim;
  const { setVim } = use(UiPreferencesContext);
  const mobile = useIsMobile();

  return mobile ? undefined : () => setVim(!saved);
};
