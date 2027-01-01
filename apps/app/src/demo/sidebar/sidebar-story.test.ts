import { afterAll, beforeAll, expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

import { colorProjects } from '../projects/project-looks';
import { openStory } from '../stories/story-app.fixture';
import { createSideRepository } from '../workspace';

let demo: Awaited<ReturnType<typeof openStory>>;

beforeAll(async () => {
  demo = await openStory('--sidebar-story', '--sealed');

  const { app, repository, stories } = demo;

  for (const [name, files] of Object.entries(stories.projects)) {
    const path = join(dirname(repository), name);

    await createSideRepository(path, files);
    await app.projects.addProjects({ paths: [path] });
  }

  await colorProjects(app, repository);
  await stories.seed(app);
  await stories.settle(app);
}, 60_000);

afterAll(() => demo.close());

test('three projects each have an icon and a color of their own', async () => {
  const { projects: listed = [] } = await demo.app.dashboard();
  const projects = listed.filter(({ name }) => name !== 'chambers');

  expect(projects.map(({ name }) => name)).toEqual([
    'test-chambers',
    'turret-calibration',
    'cake-bakery',
  ]);
  expect(new Set(projects.map(({ iconVersion }) => iconVersion)).size).toBe(3);
  expect(projects.every(({ iconVersion }) => iconVersion)).toBe(true);
  expect(new Set(projects.map(({ color }) => color)).size).toBe(3);
});

test('the chats have replied under titles that fit the sidebar, and one keeps working', async () => {
  const chats = (await demo.app.dashboard()).chats ?? [];
  const running = chats.filter(({ status }) => status === 'running');

  expect(running.map(({ summary }) => summary)).toEqual(['Sort recipe photos']);
  expect(chats.length).toBe(5);

  for (const { linkedTicket, summary } of chats) {
    expect(summary.length).toBeLessThanOrEqual(linkedTicket ? 15 : 23);
  }
});
