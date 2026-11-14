import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

const resultStepBackKeys = new Set(['escape', 'q']);

const getResultStepAction = (key: string) => (resultStepBackKeys.has(key) ? 'back' : 'continue');

export const useResultStepKeyboard = (
  isResultStep: boolean,
  onBack: () => void,
  onContinue: () => void,
) => {
  useViewKeyboard((event) => {
    if (!isResultStep || event.eventType !== 'press') return;

    if (getResultStepAction(event.name) === 'back') {
      onBack();

      return;
    }

    onContinue();
  });
};
