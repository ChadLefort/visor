import { toast } from '@visor/ui/toast';

import { turnFailure, useSettingChanges } from './setting-changes';
import { useSettings } from './useSettings';

/** What a refused change says it couldn't do, for the Appearance switch and `/thinking` alike. */
export const thinkingFailure = (on: boolean) => turnFailure(on, 'thinking in chats');

/** Whether Visor's chats show the model's thinking, for `/thinking` to flip with a word back. */
export const useThinkingShown = () => {
  const changes = useSettingChanges();

  return {
    on: useSettings().data?.settings.showThinking === true,
    set: (on: boolean) => {
      changes.set('showThinking', on || undefined, thinkingFailure(on));
      toast.success(on ? 'Chats show thinking' : 'Chats hide thinking');
    },
  };
};
