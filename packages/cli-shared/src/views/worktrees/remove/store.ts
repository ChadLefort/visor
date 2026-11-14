import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';
import { useMemo } from 'react';

type WorktreeRemoveStep =
  | 'select'
  | 'check-changes'
  | 'confirm-force'
  | 'confirm-remove'
  | 'removing'
  | 'confirm-delete-branch'
  | 'result';

const initialState = {
  step: 'select' as WorktreeRemoveStep,
  selectedIdx: -1,
  forceRemove: false,
  result: [] as string[],
  error: '',
};

export const useWorktreeRemoveStore = () => {
  const [state, update] = usePatchState(initialState);

  const actions = useMemo(
    () => ({
      setStep: (step: WorktreeRemoveStep) => update({ step }),
      setSelectedIdx: (selectedIdx: number) => update({ selectedIdx }),
      setForceRemove: (forceRemove: boolean) => update({ forceRemove }),
      setResult: (result: string[]) => update({ result }),
      appendResult: (message: string) =>
        update((current) => ({ result: [...current.result, message] })),
      setError: (error: string) => update({ error }),
      reset: () => update(initialState),
    }),
    [update],
  );

  return { ...state, ...actions };
};
