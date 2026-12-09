import type { Project } from '@visor/shared/projects/projects';

import { readBoardKeys } from '~/server/dashboard/board';
import type { FeatureContext } from '~/server/runtime/feature-context';

export const createPinContext = (
  store: FeatureContext,
  readProjects: () => Promise<Project[]>,
) => ({
  ...store,
  pinnable: async () => ({
    keys: await readBoardKeys(store.harness(), store.root()),
    projects: (await readProjects()).map((project) => project.path),
  }),
});
