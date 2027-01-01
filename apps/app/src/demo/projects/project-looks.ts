import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { ProjectColor } from '@visor/shared/projects/projects';

import type { Application } from '~/server/runtime/application';

export const CHAMBERS = 'test-chambers';
export const TURRETS = 'turret-calibration';

export const favicon = (project: string) => ({
  'favicon.png': readFileSync(join(import.meta.dir, 'icons', `${project}.png`)),
});

export const colorProject = (
  app: Application,
  repository: string,
  project: string,
  color: ProjectColor,
) => {
  const path = join(dirname(repository), project);

  return app.projects.editProject({ path, name: basename(path), color, icon: 'auto' });
};

export const colorProjects = async (app: Application, repository: string) => {
  await colorProject(app, repository, CHAMBERS, 'blue');
  await colorProject(app, repository, TURRETS, 'red');
};
