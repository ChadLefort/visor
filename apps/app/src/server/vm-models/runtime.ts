import { join } from 'node:path';

import { createModelCalls } from './calls';
import { createGivenModels } from './given';
import { createSessionFacts } from './sessions';

export const createModelsInVm = (profile: string) => {
  const calls = createModelCalls();
  const { extension, about } = createSessionFacts();

  return {
    calls,
    extension,
    ...createGivenModels(join(profile, 'given-models.json'), { calls, about }),
  };
};

export type ModelsInVm = ReturnType<typeof createModelsInVm>;
