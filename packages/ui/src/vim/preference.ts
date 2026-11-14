import { use } from 'react';

import { UiPreferencesContext } from '../preferences/context';
import { useIsMobile } from '../useIsMobile';

/** Narrow screens use normal input without changing the owner's saved desktop preference. */
export const useVimPreference = () => {
  const saved = use(UiPreferencesContext).vim;
  const mobile = useIsMobile();

  return saved && !mobile;
};

/** Turns Vim mode over, or nothing on narrow screens, where it's off and the saved choice stays. */
export const useVimToggle = () => {
  const saved = use(UiPreferencesContext).vim;
  const { setVim } = use(UiPreferencesContext);
  const mobile = useIsMobile();

  return mobile ? undefined : () => setVim(!saved);
};
