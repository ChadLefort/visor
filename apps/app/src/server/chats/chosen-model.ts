import { WorkflowControlError } from '@visor/shared/responses';
import type { AgentSettings } from '@visor/shared/types';

export const checkChosenModel = (
  check: (model: AgentSettings) => Promise<AgentSettings>,
  model: AgentSettings,
) =>
  check(model).catch((error: unknown) => {
    throw new WorkflowControlError(
      'invalid-request',
      error instanceof Error ? error.message : 'Choose an available model.',
    );
  });
