import type { Project } from '@visor/shared/projects/projects';

import type { FeatureContext } from '~/server/runtime/feature-context';

export const createPinContext = (
  store: FeatureContext,
  readProjects: () => Promise<Project[]>,
  keys: () => Promise<ReadonlySet<string>>,
) => ({
  ...store,
  pinnable: async () => ({
    keys: await keys(),
    projects: (await readProjects()).map((project) => project.path),
  }),
});
