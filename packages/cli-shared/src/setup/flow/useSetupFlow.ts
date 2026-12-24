import { useApp } from '@visor/cli-shared/app/context';
import { focusPane } from '@visor/cli-shared/app/focus';
import { useFrameSize } from '@visor/cli-shared/app/Frame';
import type { View } from '@visor/cli-shared/app/view';
import { createPageStore } from '@visor/cli-shared/page/store';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { implicitModel } from '@visor/shared/setup/implicit-model';
import { ModelLoginStatusSchema } from '@visor/shared/setup/setup';
import { SETUP_STEPS } from '@visor/shared/setup/steps';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useSaveSettings } from './settings';
import type { SetupSettings } from './settings';

type SetupFlowOptions = { settings: SetupSettings; onDone: (arrival?: View) => void };

export const useSetupFlow = ({ settings, onDone }: SetupFlowOptions) => {
  const { chats } = useApp();
  const hasList = !useFrameSize().compact;
  const save = useSaveSettings();
  const [steps] = useState(() => SETUP_STEPS.map((step) => ({ step, page: createPageStore() })));
  const [current, setCurrent] = useState(0);
  const [reached, setReached] = useState(settings.setupRerun ? SETUP_STEPS.length - 1 : 0);

  const goTo = (index: number) => {
    setCurrent(index);
    setReached(Math.max(reached, index));
    focusPane(true);
  };

  return {
    current,
    reached,
    settings,
    ...steps[current],
    next: () => goTo(current + 1),
    back: () => {
      if (current > 0) goTo(current - 1);
      else if (hasList) focusPane(false);
    },
    look: (by: 1 | -1) => setCurrent(Math.min(reached, Math.max(0, current + by))),
    open: (id: string) => {
      const index = SETUP_STEPS.findIndex((step) => step.id === id);

      if (index >= 0 && index <= reached) goTo(index);
    },
    finish: async (arrival?: View) => {
      await chats.post(API_PATHS.refreshSetup, {}, z.unknown()).catch(() => undefined);

      const logins = await chats
        .get(API_PATHS.setupModels, ModelLoginStatusSchema)
        .catch(() => undefined);

      onDone(arrival);
      await save({ ...implicitModel(settings, logins), setupComplete: true, setupRerun: false });
    },
  };
};

export type SetupFlow = ReturnType<typeof useSetupFlow>;

export type StepProps = { flow: SetupFlow };
