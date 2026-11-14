import type { OwnerPrincipal } from '@/server/auth/principal';
import { createLocalTaskActions } from '@/server/local-tasks/actions';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type Engine } from '@/server/workflow/engine';

import { createBoardPlanningActions } from './board';

export const localTaskActions = ({
  late,
  options,
}: {
  late: FeatureContext & { engine: () => Engine };
  options: { owner?: OwnerPrincipal };
}) => ({
  ...createLocalTaskActions({ ...late, owner: options.owner }),
  ...createBoardPlanningActions({ ...late, workflow: () => late.engine().workflow() }),
});
