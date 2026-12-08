import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';

export const useBackKeyboard = (enabled: boolean, onBack: () => void) => {
  useViewKeyboard((event) => {
    if (enabled && event.eventType === 'press' && isBackKey(event.name)) onBack();
  });
};
