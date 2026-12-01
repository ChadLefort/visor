import { expect, test } from 'bun:test';

import { projectGroups, projectTone } from './project-groups';
import cases from './project-groups.fixtures.json';
import type { ProjectColor } from './projects';

test.each(cases)(
  'shared fixture: $name',
  ({ projects, chats, pinned, elsewhere, groups, general }) => {
    const result = projectGroups(
      projects.map((project) => ({ ...project, color: project.color as ProjectColor | undefined })),
      chats,
      pinned,
      elsewhere,
    );

    expect(
      result.groups.map(({ project, known, chats: grouped }) => ({
        path: project.path,
        name: project.name,
        known,
        tone: projectTone(project.color),
        keys: grouped.map((chat) => chat.key),
      })),
    ).toEqual(groups);
    expect(result.general.map((chat) => chat.key)).toEqual(general);
  },
);
