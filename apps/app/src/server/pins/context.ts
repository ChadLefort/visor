import type { Project } from '@visor/shared/types';

import type { FeatureContext } from '@/server/runtime/feature-context';
import { BoardDoc } from '@/server/workflow/documents';

export const createPinContext = (
  store: FeatureContext,
  readProjects: () => Promise<Project[]>,
) => ({
  ...store,
  pinnable: async () => ({
    keys: new Set(
      Object.keys(
        (await store.harness().snapshot(BoardDoc, store.root().id, store.context))?.tickets ?? {},
      ),
    ),
    projects: (await readProjects()).map((project) => project.path),
  }),
});
