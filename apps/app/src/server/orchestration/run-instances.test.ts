import { afterEach, expect, test } from 'bun:test';

import type { LinkView } from '@visor/shared/link/link';

import { gitAt, makeRepo, removeRepos } from '~/server/git/repo.fixture';

import { createRunInstances } from './run-instances';

afterEach(removeRepos);

const view: LinkView = {
  linked: true,
  self: 'https://here.example.test',
  master: 'https://here.example.test',
  members: [
    { url: 'https://here.example.test', name: 'MacBook' },
    { url: 'https://studio.example.test', name: 'Studio' },
  ],
  sync: { todos: true, calendar: false },
};

test('a project without an origin remote runs nowhere else, though its todos can start there', async () => {
  const { path: project } = await makeRepo();
  const asked: string[] = [];

  const instances = createRunInstances(
    () => view,
    async (_url, repository) => {
      asked.push(repository);

      return { has: true, canClone: false };
    },
    async () => [project],
  );

  const [studio] = (await instances.answer(project)).instances;

  expect(studio?.run.pickable).toBe(false);
  expect(studio?.todo.pickable).toBe(true);
  expect(asked).toEqual([]);

  gitAt(project, 'remote', 'add', 'origin', 'git@github.com:acme/chambers.git');

  const answered = await instances.answer(project);

  expect(answered.repository).toBe('github.com/acme/chambers');
  expect(answered.instances[0]?.run.pickable).toBe(true);
  expect(asked).toEqual(['github.com/acme/chambers']);
});
