import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { projectTone, repositoryName } from './project-groups';
import cases from './project-groups.fixtures.json';
import { ProjectColorSchema } from './projects';

test.each(cases)('shared fixture: $name', ({ path, repositoryName: name, tone, ...project }) => {
  const color = 'color' in project ? project.color : undefined;

  expect(repositoryName(path)).toBe(name);
  expect(projectTone(z.optional(ProjectColorSchema).parse(color))).toBe(tone);
});
