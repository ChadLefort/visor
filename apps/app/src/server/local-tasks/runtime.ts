import type { OwnerPrincipal } from '@/server/auth/principal';
import { createLocalTaskActions } from '@/server/local-tasks/actions';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { ReadSettings } from '@/server/settings/repository';
import { type Engine } from '@/server/workflow/engine';

import { createBoardPlanningActions } from './board';

export const localTaskActions = ({
  late,
  options,
  readSettings,
}: {
  late: FeatureContext & { engine: () => Engine };
  options: { owner?: OwnerPrincipal };
  readSettings: ReadSettings;
}) => ({
  ...createLocalTaskActions({ ...late, readSettings, owner: options.owner }),
  ...createBoardPlanningActions({ ...late, workflows: () => late.engine().workflows() }),
});
