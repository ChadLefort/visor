import { thinkingShownNotice } from '@visor/shared/composer/thinking-command';
import { toast } from '@visor/ui/toasts/toast';

import { turnFailure, useSettingChanges } from './setting-changes';
import { useSettings } from './useSettings';

export const thinkingFailure = (on: boolean) => turnFailure(on, 'thinking in chats');

export const useThinkingShown = () => {
  const changes = useSettingChanges();

  return {
    on: useSettings().data?.settings.showThinking === true,
    set: (on: boolean) => {
      changes.set('showThinking', on || undefined, thinkingFailure(on));
      toast.success(thinkingShownNotice(on));
    },
  };
};
