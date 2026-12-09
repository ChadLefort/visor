import type { AgentSettings } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';

export const checkChosenModel = (
  check: (model: AgentSettings) => Promise<AgentSettings>,
  model: AgentSettings,
) =>
  check(model).catch((error: unknown) => {
    throw new RequestError(
      'invalid-request',
      error instanceof Error ? error.message : 'Choose an available model.',
    );
  });
