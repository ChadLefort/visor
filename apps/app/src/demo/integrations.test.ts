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

import { createGithubPanel } from '~/server/github/panel';
import { createJiraWatcher, JiraDoc } from '~/server/jira/jira';
import { createJiraPanel } from '~/server/jira/panel';

import { demoGh, demoJiraReader, demoJiraRest } from './integrations';
import { DEMO_JIRA_BOARD } from './jira-boards';
import { demoScenarios } from './script';

const TransitionsSchema = z.object({
  transitions: z.array(z.object({ id: z.string(), to: z.object({ name: z.string() }) })),
});

const move = async (key: string, status: string) => {
  const path = `/issue/${key}/transitions`;
  const { transitions } = TransitionsSchema.parse(await demoJiraRest.request(path));
  const id = transitions.find(({ to }) => to.name === status)?.id;

  await demoJiraRest.request(path, { method: 'POST', body: { transition: { id } } });
};

const harnesses: Harness[] = [];

afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(BACKGROUND_CONTEXT);

  await move('TEST-426', 'To Do');
});

const watchDemoJira = async () => {
  const admitted: string[] = [];

  const watcher = createJiraWatcher(
    25,
    async ({ key }) => {
      admitted.push(key);
    },
    demoJiraReader,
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
  expect((await demoJiraReader(AbortSignal.timeout(1000))).map(({ key }) => key)).toEqual([
    'TEST-415',
    'TEST-436',
  ]);
});

it("starts one of Chell's tickets moved to In Progress on the next poll", async () => {
  const { admitted, watch } = await watchDemoJira();

  await eventually(async () => (await watch())?.baseline === true);
  expect((await watch())?.error).toBeUndefined();
  expect(admitted).toEqual([]);

  await move('TEST-426', 'In Progress');
  await eventually(async () => (await watch())?.seen.includes('TEST-426') === true);
  expect(admitted).toEqual(['TEST-426']);
});

it("suggests TEST-436 in the Link picker's first eight board tickets", async () => {
  const board = await createJiraPanel(demoJiraRest, async () => DEMO_JIRA_BOARD).board();

  // Matches `SUGGESTED` in `@visor/shared/search`.
  expect(board.slice(0, 8).map(({ key }) => key)).toEqual([
    'TEST-412',
    'TEST-415',
    'TEST-417',
    'TEST-419',
    'TEST-421',
    'TEST-424',
    'TEST-426',
    'TEST-436',
  ]);
});

it('has the Jira issue for every scripted ticket and the pull request each one opens', async () => {
  const jira = createJiraPanel(demoJiraRest, async () => DEMO_JIRA_BOARD);
  const github = createGithubPanel(demoGh);
  const scenarios = demoScenarios('http://site.test');

  const opened = scenarios.flatMap(({ steps }) =>
    (steps?.publish ?? []).flatMap(({ call }) => {
      const { target } = z.object({ target: z.string() }).parse(call([]).arguments);

      return /\/pull\/(\d+)$/.exec(target)?.[1] ?? [];
    }),
  );

  expect(opened.length).toBeGreaterThan(0);

  for (const { key, summary } of scenarios) {
    expect((await jira.issue(key)).summary).toBe(summary);
  }

  for (const number of opened) {
    expect((await github.readPull('aperture/test-chambers', Number(number))).pull.number).toBe(
      Number(number),
    );
  }
});
