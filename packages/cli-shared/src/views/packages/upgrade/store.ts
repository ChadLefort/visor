import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';
import { useMemo } from 'react';

import { initialPackageUpgradeState } from './types';
import type { PackageUpgradeState, Step } from './types';

export const usePackageUpgradeStore = () => {
  const [{ step, state }, update] = usePatchState({
    step: 'select-package' as Step,
    state: initialPackageUpgradeState,
  });

  const actions = useMemo(
    () => ({
      setStep: (next: Step) => update({ step: next }),
      setState: (updater: (current: PackageUpgradeState) => PackageUpgradeState) =>
        update((current) => ({ state: updater(current.state) })),
    }),
    [update],
  );

  return { step, state, ...actions };
};
