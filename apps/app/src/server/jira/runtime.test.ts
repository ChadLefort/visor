import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';

import { loadConfig } from '~/server/runtime/config.fixture';

import { createJiraWatcher, JiraDoc } from './jira';
import { createJiraCandidateStore, ensureJiraWatcher } from './runtime';

const context = BACKGROUND_CONTEXT;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});

const source = { key: 'PROJ-5011', summary: 'Fresh Jira summary' };

const openStore = async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  cleanups.push(() => harness.close(context));

  const root = await harness.root(context);
  const watch = () => harness.snapshot(JiraDoc, root.id, context);

  return { root, watch, store: createJiraCandidateStore(harness, root) };
};

it('an older refresh that lands last answers with the newer list and never overwrites it', async () => {
  const { store, watch } = await openStore();
  const older = store.begin();
  const newer = store.begin();

  expect(await store.save(newer, [source])).toEqual([source]);
  expect(await store.save(older, [])).toEqual([source]);
  expect((await watch())?.candidates).toEqual([source]);
});

it('a refresh of the account that was left saves nothing', async () => {
  const { store, watch } = await openStore();
  const older = store.begin();

  await store.save(store.begin(), [source]);
  await store.forgetAccount();
  expect(await store.save(older, [source])).toEqual([]);
  expect((await watch())?.candidates).toBeUndefined();
  expect(await store.save(store.begin(), [source])).toEqual([source]);
});

it('a newer refresh that never lands leaves an earlier one to save', async () => {
  const { store, watch } = await openStore();
  const earlier = store.begin();

  store.begin();

  expect(await store.save(earlier, [source])).toEqual([source]);
  expect((await watch())?.candidates).toEqual([source]);
});

it("a refresh keeps the watcher's stored error", async () => {
  const { store, watch, root } = await openStore();

  await root.commit(async (tx) => {
    (await tx.doc(JiraDoc, root.id)).error = 'No default model is set.';
  }, context);
  await store.save(store.begin(), [source]);

  expect(await watch()).toEqual({
    baseline: false,
    seen: [],
    error: 'No default model is set.',
    candidates: [source],
  });
});

it('turning auto-start back on takes a new baseline, while a restart keeps the old one', async () => {
  const watcher = createJiraWatcher(
    60_000,
    async () => undefined,
    async () => [],
    async () => DEFAULT_JIRA_BOARD,
    () => 'chell',
  );

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'jira-watch-test', tasks: [watcher] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry },
    context,
  );

  cleanups.push(() => harness.close(context));

  const root = await harness.root(context);
  const watch = () => harness.snapshot(JiraDoc, root.id, context);

  const turn = (jiraEnabled: boolean) =>
    ensureJiraWatcher({ ...loadConfig(), jiraEnabled }, harness, root, watcher);

  await turn(true);
  await root.commit(async (tx) => {
    Object.assign(await tx.doc(JiraDoc, root.id), { baseline: true, seen: ['PROJ-1'] });
  }, context);

  await turn(true);
  expect(await watch()).toMatchObject({ baseline: true, seen: ['PROJ-1'] });

  await turn(false);
  await turn(true);
  expect(await watch()).toMatchObject({ baseline: false, seen: [] });
});
