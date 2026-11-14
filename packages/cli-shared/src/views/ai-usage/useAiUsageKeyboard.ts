import { useToast } from '@visor/cli-shared/components/Toast';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

import { getAiUsageKeyAction } from './ai-usage-keyboard';

export const useAiUsageKeyboard = (
  loading: boolean,
  onBack: () => void,
  onRefresh: () => Promise<unknown>,
  onToggleMore: () => void,
) => {
  const { toast } = useToast();

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    const action = getAiUsageKeyAction(event.name, loading);

    if (action === 'refresh') {
      toast('Refreshing...', 'info');
      void onRefresh();

      return;
    }

    if (action === 'toggle-more') {
      onToggleMore();

      return;
    }

    if (action === 'back') onBack();
  });
};
