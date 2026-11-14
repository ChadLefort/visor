import { WorkflowControlError } from '@visor/shared/responses';
import type { AgentSettings } from '@visor/shared/types';

/** Checks a model the owner chose for chats Visor starts on its own; a refusal is theirs to fix. */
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
