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
import { parsePatch } from '~/web/diff/parse-patch';

import { openedPulls } from './github';
import { createDemoGh, createDemoJira } from './integrations';
import { DEMO_JIRA_BOARD } from './jira-boards';
import { LARGE_PULL, OVERSIZE_PULL } from './large-pulls/large-pulls';
import { demoScenarios } from './script';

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

  expect((await reader(new AbortController().signal)).map(({ key }) => key)).toEqual([
    'TEST-415',
    'TEST-436',
  ]);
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

it('has the Jira issue for every scripted ticket and the pull request each one opens', async () => {
  const jira = createJiraPanel(createDemoJira().rest, async () => DEMO_JIRA_BOARD);
  const github = createGithubPanel(createDemoGh());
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

it('finds a pull request by its number or the words of its title, once it is open', async () => {
  const github = createGithubPanel(createDemoGh());

  const found = async (words: string) =>
    (await github.searchPulls(words)).map(({ number }) => number);

  expect(await found('124')).toEqual([124]);
  expect(await found('One-page')).toEqual([104]);
  expect(await found('135')).toEqual([]);

  openedPulls.set(135, new Date().toISOString());

  try {
    expect(await found('135')).toEqual([135]);
  } finally {
    openedPulls.delete(135);
  }
});

it("lists a ticket's pull request on the ticket, once it is open", async () => {
  const github = createGithubPanel(createDemoGh());

  expect(await github.readTicketPulls('TEST-436')).toEqual([]);

  openedPulls.set(135, new Date().toISOString());

  try {
    const pulls = await createGithubPanel(createDemoGh()).readTicketPulls('TEST-436');

    expect(pulls.map(({ number }) => number)).toEqual([135]);
  } finally {
    openedPulls.delete(135);
  }
});

it('dates everything on a pull request from when the agent opened it', async () => {
  const github = createGithubPanel(createDemoGh());
  const opened = new Date().toISOString();

  openedPulls.set(135, opened);

  try {
    const { pull, comments, threads } = await github.readPull('aperture/test-chambers', 135);

    const said = [...comments, ...threads.flatMap((thread) => thread.comments)];

    expect(pull.updatedAt).toBe(opened);
    expect(said.map(({ createdAt }) => createdAt)).toEqual([opened, opened, opened]);
  } finally {
    openedPulls.delete(135);
  }
});

it('has a pull request at the size of diff GitHub still sends, and one past it', async () => {
  const github = createGithubPanel(createDemoGh());

  for (const number of [LARGE_PULL, OVERSIZE_PULL]) {
    const { pull, threads } = await github.readPull('aperture/test-chambers', number);
    const { patch } = await github.readPullDiff('aperture/test-chambers', number);
    const files = parsePatch(patch);
    const shown = new Map(files.map((file) => [file.name, file]));

    expect(files).toHaveLength(300);
    expect(threads).toHaveLength(80);
    expect(threads.every(({ path }) => shown.has(path))).toBe(true);
    expect(patch.split('\n').length > 20_000).toBe(number === OVERSIZE_PULL);
    expect(
      files.flatMap(({ hunks }) => hunks).reduce((sum, hunk) => sum + hunk.additionLines, 0),
    ).toBe(pull.additions);
  }
});

it('merges a pull request that is approved with its checks green', async () => {
  const github = createGithubPanel(createDemoGh());
  const { merge } = await github.readPull('aperture/test-chambers', 124);

  expect(merge).toMatchObject({
    methods: ['MERGE', 'SQUASH'],
    preferred: 'SQUASH',
    status: 'clean',
  });
  expect(
    await github.merge('aperture/test-chambers', 124, {
      method: 'SQUASH',
      head: merge?.head ?? '',
    }),
  ).toEqual({ status: 'merged' });
  expect((await github.readPull('aperture/test-chambers', 124)).pull.state).toBe('merged');
});

it('remembers which files of a pull request were viewed', async () => {
  const github = createGithubPanel(createDemoGh());
  const viewed = async () => (await github.readViewedFiles('aperture/test-chambers', 124)).paths;

  await github.setViewedFile('aperture/test-chambers', 124, 'src/board.ts', true);
  expect(await viewed()).toEqual(['src/board.ts']);

  await github.setViewedFile('aperture/test-chambers', 124, 'src/board.ts', false);
  expect(await viewed()).toEqual([]);
});
