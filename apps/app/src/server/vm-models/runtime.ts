import { createModelCalls } from './calls';
import { createGivenModels, givenModelsPath } from './given';
import { createSessionFacts } from './sessions';

export const createModelsInVm = (profile: string) => {
  const calls = createModelCalls();
  const { extension, about } = createSessionFacts();

  return {
    calls,
    extension,
    ...createGivenModels(givenModelsPath(profile), { calls, about }),
  };
};

export type ModelsInVm = ReturnType<typeof createModelsInVm>;
