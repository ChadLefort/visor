import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod';

import { createJiraWatcher, JiraDoc } from '~/server/jira/jira';

import { DEMO_JIRA_BOARD } from '../jira-boards';
import { createDemoJira } from './jira';

const TransitionsSchema = z.object({
  transitions: z.array(z.object({ id: z.string(), to: z.object({ name: z.string() }) })),
});

type DemoJira = ReturnType<typeof createDemoJira>;

const move = async ({ rest }: DemoJira, key: string, status: string) => {
  const path = `/issue/${key}/transitions`;
  const { transitions } = TransitionsSchema.parse(await rest.request(path));
  const id = transitions.find(({ to }) => to.name === status)?.id;

  await rest.request(path, { method: 'POST', body: { transition: { id } } });
};

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(BACKGROUND_CONTEXT);
});

const watchDemoJira = async ({ reader }: DemoJira) => {
  const admitted: string[] = [];

  const watcher = createJiraWatcher(
    25,
    async ({ key }) => {
      admitted.push(key);
    },
    reader,
    async () => DEMO_JIRA_BOARD,
    () => 'chell',
  );

  const registry = createRegistry();

  registry.install(defineExtension({ name: 'demo-jira-test', tasks: [watcher] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { registry, models: createModels() },
    BACKGROUND_CONTEXT,
  );

  harnesses.push(harness);

  const root = await harness.root(BACKGROUND_CONTEXT);

  await root.commit(
    (tx) => tx.createTask(watcher, {}, { ownership: { kind: 'conversation' }, background: true }),
    BACKGROUND_CONTEXT,
  );
  harness.resume();

  return { admitted, watch: () => harness.snapshot(JiraDoc, root.id, BACKGROUND_CONTEXT) };
};

it("reads only Chell's tickets in the Sprint board's building lane", async () => {
  const { reader } = createDemoJira();

  expect(
    (await reader(new AbortController().signal, DEMO_JIRA_BOARD)).map(({ key }) => key),
  ).toEqual(['TEST-415', 'TEST-436']);
});

it('reads the board it is given, so one with no building lane reads nothing', async () => {
  const { reader } = createDemoJira();

  expect(await reader(new AbortController().signal, { ...DEMO_JIRA_BOARD, stages: {} })).toEqual(
    [],
  );
});

it("starts one of Chell's tickets moved to In Progress on the next poll", async () => {
  const jira = createDemoJira();
  const { admitted, watch } = await watchDemoJira(jira);

  await eventually(async () => (await watch())?.baseline === true);
  expect((await watch())?.error).toBeUndefined();
  expect(admitted).toEqual([]);

  await move(jira, 'TEST-426', 'In Progress');
  await eventually(async () => (await watch())?.seen.includes('TEST-426') === true);
  expect(admitted).toEqual(['TEST-426']);
});
