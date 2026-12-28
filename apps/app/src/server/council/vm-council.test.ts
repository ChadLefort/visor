import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { REPLACED_BY } from '@visor/shared/vms/vm-models';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const GEMINI = 'antigravity/gemini-4-neon:high';
const HERE = 'fixture/fixture';

type Lineup = { workers?: string[]; reviewers?: string[]; applier?: string };

const councilFile = ({ workers = [HERE], reviewers = [HERE], applier }: Lineup) =>
  [
    '---',
    'bestOfN:',
    ...(applier ? ['  worktree: true'] : []),
    '  workers:',
    ...workers.map((model) => `    - model: ${model}`),
    '  reviewers:',
    ...reviewers.map((model) => `    - model: ${model}`),
    ...(applier ? ['  finalApplier:', `    model: ${applier}`] : []),
    '---',
    'Check $@',
  ].join('\n');

type Options = { lineup: Lineup; vm?: boolean; google?: string; auto?: boolean };

const open = async ({ lineup, vm = true, google, auto }: Options) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-vm-council-'));
  const file = join(root, 'councils', 'check.md');
  const { options, faux } = createFixtureModels();
  const heard: string[] = [];

  const answer = ({ messages }: TranscriptContext) => {
    heard.push(JSON.stringify(messages.findLast(({ role }) => role !== 'system')?.content));

    return fauxAssistantMessage('Looks right.');
  };

  faux.setResponses(Array.from({ length: 50 }, () => answer));
  await mkdir(join(root, 'councils'), { recursive: true });
  await writeFile(file, councilFile(lineup));

  const others = [
    ...(google
      ? [fauxProvider({ provider: 'google', models: [{ id: google, reasoning: true }] })]
      : []),
    ...(vm
      ? []
      : [
          fauxProvider({
            provider: 'antigravity',
            models: [{ id: 'gemini-4-neon', reasoning: true }],
          }),
        ]),
  ];

  if (vm) process.env.VISOR_VM_FOLDER = root;

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      database: join(root, 'state.sqlite'),
      jiraProjects: { PROJ: [root] },
    },
    storage: new MemoryStorage(),
    modelOptions: {
      ...options,
      createRuntime: async (...asked) => {
        const runtime = await options.createRuntime?.(...asked);

        if (!runtime) throw new Error('The fixture has no models.');

        for (const other of others) {
          other.setResponses(Array.from({ length: 10 }, () => fauxAssistantMessage('Fine.')));
          runtime.registerNativeProvider(other.provider);
        }

        return runtime;
      },
    },
  }).finally(() => {
    delete process.env.VISOR_VM_FOLDER;
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  if (auto) {
    const { revision, settings } = await app.settings.snapshot();

    const stages = DEFAULT_WORKFLOW.stages.map((stage) =>
      stage.id === 'research' ? { ...stage, council: 'check' } : stage,
    );

    await app.settings.update({
      revision,
      settings: {
        ...settings,
        workflowDefaultMode: 'auto',
        workflow: { ...DEFAULT_WORKFLOW, stages },
      },
    });
  }

  const finished = (key: string) =>
    eventually(async () => {
      const run = (await app.conversations.snapshot(key)).council?.runs[0];

      return run?.phase === 'done' ? run : undefined;
    });

  const propose = async () => {
    const { key } = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, FIXTURE_OWNER);

    await settleChat(app, key);
    await app.council.mention(key, '@council:check the listing');

    const proposal = (await app.conversations.snapshot(key)).council?.proposal;

    if (!proposal) throw new Error('No proposal.');

    return { key, proposal };
  };

  return { app, file, heard, finished, propose };
};

const LEFT_OUT = {
  note: 'Reviewer on gemini-4-neon left out, because Antigravity isn’t available in VMs yet',
};

it('leaves an Antigravity reviewer out beside another one, and starts in Auto', async () => {
  const lineup = { reviewers: [GEMINI, HERE] };
  const { app, file, heard, finished } = await open({ lineup, auto: true });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Change it', description: '' });
  await settleChat(app, 'PROJ-1');

  const run = await finished('PROJ-1');

  expect(run.members.map(({ role, model }) => [role, model])).toEqual([
    ['worker', HERE],
    ['reviewer', HERE],
  ]);
  await eventually(() => heard.some((text) => text.includes(LEFT_OUT.note)));
  expect(await readFile(file, 'utf8')).toBe(councilFile(lineup));
});

it.each([
  ['reviewer', { reviewers: [GEMINI] }, 'r1'],
  ['worker', { workers: [GEMINI] }, 'w1'],
] as const)('runs the only %s on the chat’s own model, and says so', async (role, lineup, slot) => {
  const { app, heard, finished, propose } = await open({
    lineup: Object.fromEntries(Object.entries(lineup).map(([part, models]) => [part, [...models]])),
  });

  const { key, proposal } = await propose();

  expect(proposal).toMatchObject({ problems: [], notes: [{ slot, note: REPLACED_BY.chat }] });
  await app.council.start(key, proposal);

  const run = await finished(key);

  expect(run.members.find((member) => member.role === role)?.model).toBe(HERE);
  await eventually(() => heard.some((text) => text.includes(REPLACED_BY.chat)));
});

it('keeps one of several members that are all on Antigravity', async () => {
  const { propose } = await open({ lineup: { reviewers: [GEMINI, GEMINI] } });
  const { proposal } = await propose();

  expect(proposal.lineup.reviewers.map(({ id }) => id)).toEqual(['r1']);
  expect(proposal.notes).toEqual([LEFT_OUT, { slot: 'r1', note: REPLACED_BY.chat }]);
});

it('lets the chat’s own model apply what Antigravity would have', async () => {
  const { propose } = await open({ lineup: { applier: GEMINI } });
  const { proposal } = await propose();

  expect(proposal).toMatchObject({
    problems: [],
    notes: [{ slot: 'apply', note: REPLACED_BY.chat }],
  });
});

it('uses the same Gemini model through a Google API key, until the owner picks another', async () => {
  const { app, finished, propose } = await open({
    lineup: { reviewers: [GEMINI, HERE] },
    google: 'gemini-4-neon',
  });

  const { key, proposal } = await propose();
  const [first, ...rest] = proposal.lineup.reviewers;

  if (!first) throw new Error('No reviewer.');

  expect(proposal.notes).toEqual([{ slot: 'r1', note: REPLACED_BY.same }]);

  const changed = {
    ...proposal,
    lineup: {
      ...proposal.lineup,
      reviewers: [{ ...first, model: { provider: 'fixture', modelId: 'fixture' } }, ...rest],
    },
  };

  expect((await app.council.edit(key, changed)).proposal?.notes).toEqual([]);
  await app.council.edit(key, proposal);
  await app.council.start(key, proposal);
  expect((await finished(key)).members[1]?.model).toBe('google/gemini-4-neon');
});

it('takes no other Gemini model for a match', async () => {
  const { propose } = await open({
    lineup: { reviewers: [GEMINI, HERE] },
    google: 'gemini-4-neon-preview',
  });

  expect((await propose()).proposal.notes).toEqual([LEFT_OUT]);
});

it('changes nothing for a chat on this computer', async () => {
  const { app, finished, propose } = await open({
    lineup: { reviewers: [GEMINI, HERE] },
    vm: false,
    google: 'gemini-4-neon',
  });

  const { key, proposal } = await propose();

  expect(proposal.lineup.reviewers).toHaveLength(2);
  expect(proposal).not.toHaveProperty('notes');
  await app.council.start(key, proposal);
  expect((await finished(key)).members[1]?.model).toBe('antigravity/gemini-4-neon');
});
