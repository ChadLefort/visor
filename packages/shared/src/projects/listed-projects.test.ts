import { expect, it } from 'bun:test';

import { listedProjects } from './listed-projects';

it('lists the projects in their order, then folders that only have chats', () => {
  const listed = listedProjects(
    [
      { path: '/work/shop', name: 'Shop' },
      { path: '/work/blog', name: 'Blog' },
    ],
    [
      { id: 'chats', keys: ['a'] },
      { id: 'project:/work/tools', keys: ['b'] },
      { id: 'project:/work/blog', keys: ['c'] },
    ],
  );

  expect(listed.map(({ project, known }) => [project.name, known])).toEqual([
    ['Shop', true],
    ['Blog', true],
    ['tools', false],
  ]);
});
