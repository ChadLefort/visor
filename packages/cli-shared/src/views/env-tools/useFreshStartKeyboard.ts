import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';

export const useFreshStartKeyboard = (isResultStep: boolean, onBack: () => void) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (!isResultStep) return;

    if (isBackKey(event.name)) onBack();
  });
};
