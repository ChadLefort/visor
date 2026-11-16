import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings';
import { needsOwner } from '@visor/shared/types';
import {
  DEFAULT_WORKFLOW,
  type NamedWorkflow,
  runStages,
  workflowLookup,
} from '@visor/shared/workflow-config';
import { eventually } from '@visor/testing/eventually.fixture';

import { createApiHandler } from '@/server/api';
import { hashKey } from '@/server/auth/key-hash';
import { createLocalFixture } from '@/server/auth/local.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { newKey } from '@/server/link/config';
import type { Application } from '@/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createSettingsRepository } from '@/server/settings/repository';
import { BoardDoc, ItemDoc, requireItem } from '@/server/workflow/documents';

const context = BACKGROUND_CONTEXT;
const TOWER = 'https://visor-tower.example.test';
const MAC = 'https://visor-mac.example.test';
const ORIGIN = 'git@github.com:acme/site.git';
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  mock.restore();
});

type Message = { role: string; content: unknown; toolName?: string };

type Transcript = { messages: Message[] };

const said = (message: Message | undefined) => {
  const content = message?.content;

  if (typeof content === 'string') return content;

  return Array.isArray(content)
    ? content
        .flatMap((block: { type?: string; text?: string }) =>
          block.type === 'text' && block.text ? [block.text] : [],
        )
        .join('\n')
    : '';
};

const lastOf = ({ messages }: Transcript) => messages.findLast(({ role }) => role !== 'system');

const stageOf = ({ messages }: Transcript) =>
  messages
    .map(said)
    .join('\n')
    .match(/## Stage: ([a-z][a-z0-9-]*)/g)
    ?.at(-1)
    ?.slice('## Stage: '.length);

const call = (name: string, args: JsonObject) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

// The run on Mac asks the owner once, then reports each of its stages.
const macAgent = (transcript: Transcript) => {
  const last = lastOf(transcript);

  if (last?.toolName === 'stage_report' && !said(last).includes('## Stage:'))
    return fauxAssistantMessage('Handed back.');

  if (last?.toolName === 'ask_question') return fauxAssistantMessage('Waiting.');

  if (!transcript.messages.some((message) => message.toolName === 'ask_question'))
    return call('ask_question', {
      question: 'Which API version?',
      options: [{ label: 'v1' }, { label: 'v2' }],
    });

  const stage = stageOf(transcript);

  return stage
    ? call('stage_report', { stage, outcome: 'completed', summary: `Finished ${stage}.` })
    : fauxAssistantMessage('Done.');
};

// The ticket on Tower splits one part off to Mac, passes the owner's "Tell API part: …" to it,
// and reports the Run stage whenever a report wakes it.
const towerAgent = (transcript: Transcript) => {
  const last = lastOf(transcript);
  const text = said(last);
  const stage = stageOf(transcript);

  const loaded = transcript.messages.some(
    (message) => message.toolName === 'tool_search' && said(message).includes('message_run'),
  );

  if (last?.toolName === 'tool_search' && !text.includes('message_run'))
    return call('propose_split', {
      lines: [{ title: 'API part', brief: 'Change the API.', instance: 'Mac' }],
    });

  if (last?.toolName === 'tool_search')
    return call('message_run', { run: 'API part', message: 'Use v2.' });

  if (
    last?.role === 'toolResult' &&
    (last.toolName !== 'stage_report' || text.includes('Not recorded'))
  )
    return fauxAssistantMessage('Waiting.');

  const told = transcript.messages.findLast((message) =>
    said(message).startsWith('Tell API part: '),
  );

  if (told && last === told)
    return loaded
      ? call('message_run', {
          run: 'API part',
          message: said(told).slice('Tell API part: '.length),
        })
      : call('tool_search', { query: 'message run' });

  if (stage === 'research')
    return call('stage_report', { stage, outcome: 'completed', summary: 'One part.', split: true });

  if (stage === 'split') return call('tool_search', { query: 'propose split' });

  if (stage === 'run') return call('stage_report', { stage, outcome: 'completed', summary: 'In.' });

  return fauxAssistantMessage('Later.');
};

const KEYS: Record<string, string> = { [TOWER]: newKey(), [MAC]: newKey() };

const GROUP = {
  master: TOWER,
  members: [
    { url: TOWER, name: 'Tower', keyHash: hashKey(KEYS[TOWER] ?? '') },
    { url: MAC, name: 'Mac', keyHash: hashKey(KEYS[MAC] ?? '') },
  ],
  at: 1,
};

// Each instance's API by its link address; one left out, or answering for itself, is offline.
const peers = new Map<string, (request: Request) => Promise<Response> | Response>();

const routePeers = () =>
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        const base = [...peers.keys()].find((origin) => url.startsWith(origin));
        const answer = base && peers.get(base);

        if (!answer) throw new TypeError('That instance is offline.');

        return answer(
          new Request(url, {
            method: init?.method ?? 'POST',
            headers: init?.headers,
            body: init?.body,
          }),
        );
      },
      { preconnect: fetch.preconnect },
    ),
  );

const openInstance = async (
  self: string,
  change: Partial<SettingsValues>,
  agent: (transcript: Transcript) => unknown,
) => {
  const local = await createLocalFixture();

  cleanups.push(local.close);

  const settings = await createSettingsRepository(local.store);
  const current = await settings.read();

  await settings.update({
    revision: current.revision,
    settings: { ...current.settings, ...change },
  });

  const config = { ...loadConfig({ PUBLIC_ORIGIN: local.origin }), database: local.database };
  const { options, faux } = createFixtureModels();

  faux.setResponses(Array.from({ length: 200 }, () => agent as never));

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    owner: local.owner,
    settings,
    secrets: createMemorySecretRows({
      link: { self, key: KEYS[self] ?? '', group: GROUP, shared: {}, invites: [] },
    }),
    jiraReader: async () => [],
    runPollMs: 50,
  });

  cleanups.push(() => app.close());

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(api.close);

  // Tower calls it at its link address; it answers as it would at its own.
  const serve = (request: Request) =>
    api.fetch(
      new Request(request.url.replace(self, config.origin), {
        method: request.method,
        headers: { ...Object.fromEntries(request.headers), host: new URL(config.origin).host },
        body: request.body,
        duplex: 'half',
      } as RequestInit),
    );

  return { app, serve };
};

const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());

  return ran.stdout.toString().trim();
};

// Tower's checkout of the site, and Mac's own clone of it, both with the same origin remote.
const checkouts = async () => {
  routePeers();

  const folder = await realpath(await mkdtemp(join(tmpdir(), 'visor-peer-runs-')));
  const tower = join(folder, 'tower');
  const mac = join(folder, 'mac');

  cleanups.push(() => rm(folder, { recursive: true, force: true }));
  Bun.spawnSync(['mkdir', '-p', tower]);
  git(tower, 'init', '-q', '-b', 'main');
  await Bun.write(join(tower, 'a.txt'), 'one\n');
  git(tower, 'add', '.');
  git(tower, 'commit', '-q', '-m', 'Start');
  git(folder, 'clone', '-q', tower, mac);

  git(tower, 'remote', 'add', 'origin', ORIGIN);
  git(mac, 'remote', 'set-url', 'origin', ORIGIN);

  return { folder, tower, mac };
};

const MAC_FLOW: NamedWorkflow = {
  id: 'mac-flow',
  name: 'Mac flow',
  stages: DEFAULT_WORKFLOW.stages.filter((stage) => ['research', 'implement'].includes(stage.id)),
};

// Mac with Orchestrator off, whose project follows a workflow Tower doesn't have.
const openMac = async (repository: string) => {
  const mac = await openInstance(MAC, { orchestrator: false, workflows: [MAC_FLOW] }, macAgent);

  await seedProjects(mac.app, [repository]);
  await mac.app.projects.editProject({
    path: repository,
    name: 'Site',
    color: 'default',
    icon: 'auto',
    workflow: MAC_FLOW.id,
  });
  peers.set(MAC, mac.serve);

  return mac.app;
};

const openTower = async (repository: string) => {
  const tower = await openInstance(
    TOWER,
    { orchestrator: true, workflowDefaultMode: 'auto', jiraProjects: { PROJ: [repository] } },
    towerAgent,
  );

  peers.set(TOWER, tower.serve);
  await seedProjects(tower.app, [repository]);
  await tower.app.jira.createTicket({ key: 'PROJ-1', summary: 'Split it', description: '' });
  await settle(tower.app, 'PROJ-1');

  return tower.app;
};

const settle = async (app: Application, key: string) => {
  const id = await app.conversations.conversationId(key);

  await (await app.harness.conversation(id, context))?.waitForIdle(context);

  return app.conversations.snapshot(key);
};

const itemOf = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[key];

  return { id, item: id ? (await app.harness.snapshot(ItemDoc, id, context))?.item : undefined };
};

afterEach(() => peers.clear());

test('a part runs on another instance with its workflow, reports back, and its branch comes home', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);

  expect((await tower.conversations.snapshot('PROJ-1')).split?.proposal?.lines[0]?.instance).toBe(
    MAC,
  );

  const started = await tower.split.startSplit('PROJ-1');
  const again = await tower.split.startSplit('PROJ-1');
  const [run] = started?.runs ?? [];

  expect(run?.instance).toMatchObject({ url: MAC, name: 'Mac' });
  expect(again?.runs).toEqual(started?.runs);

  const key = run?.instance?.key ?? '';

  // Mac follows its own workflow for the project, with its own plan, though its switch is off.
  expect((await itemOf(mac, key)).item).toMatchObject({
    workflow: MAC_FLOW.id,
    stagePlan: runStages(
      workflowLookup({ workflow: DEFAULT_WORKFLOW, workflows: [MAC_FLOW], orchestrator: true })(
        MAC_FLOW.id,
      ),
    ).map((stage) => stage.id),
    runOf: { key: 'PROJ-1', instance: { url: TOWER } },
    origin: 'agent',
    sourceRepo: there,
  });
  expect(
    Object.keys((await mac.harness.snapshot(BoardDoc, mac.root.id, context))?.tickets ?? {}),
  ).toEqual([key]);

  // Its question reaches Tower, which needs the owner for it; on Mac it isn't in Needs you.
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );

  const waiting = await tower.conversations.snapshot('PROJ-1');

  expect(waiting.ticket.runsWaiting?.[0]).toMatchObject({ instance: { url: MAC, key } });
  expect(waiting.ticket.runs?.[0]).toMatchObject({ state: 'waiting', instance: { url: MAC } });
  expect(needsOwner(waiting.ticket)).toBe(true);
  expect(needsOwner((await mac.conversations.snapshot(key)).ticket)).toBe(false);

  // The run commits on its branch, then hears the owner's answer and hands back.
  git(there, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(there, 'a.txt'), 'two\n');
  git(there, 'commit', '-q', '-am', 'The API part');
  git(there, 'checkout', '-q', 'main');

  const { id } = await itemOf(mac, key);

  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = 'PROJ-1-api';
    item.workspace = there;
  }, context);
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  await eventually(async () =>
    (await mac.conversations.snapshot(key)).messages.some((message) =>
      message.text.includes('Use v2.'),
    ),
  );
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.stage === 'combine',
  );

  const split = await tower.split.readSplit('PROJ-1');

  expect(split?.runs[0]).toMatchObject({ state: 'handed-back', branch: 'PROJ-1-proj-1-api' });
  expect(git(home, 'rev-parse', 'PROJ-1-proj-1-api')).toBe(git(there, 'rev-parse', 'PROJ-1-api'));
  expect((await itemOf(mac, key)).item?.runOf?.state).toBe('handed-back');
}, 60_000);

test('a part whose instance is away stays startable, and one too old to know runs fails saying so', async () => {
  const { tower: home, mac: there } = await checkouts();
  const tower = await openTower(home);

  // Mac is offline: nothing starts, and Start can try again.
  const away = (await tower.split.startSplit('PROJ-1'))?.runs[0];

  expect(away).toMatchObject({
    state: 'working',
    note: expect.stringContaining("Mac didn't answer"),
  });
  expect(away?.instance?.key).toBeUndefined();
  expect((await tower.conversations.snapshot('PROJ-1')).ticket.stage).toBe('split');

  // An older Mac refuses a path it doesn't know as it refuses a stranger.
  peers.set(MAC, () => Response.json({ error: 'Unknown linked instance.' }, { status: 403 }));

  const old = (await tower.split.startSplit('PROJ-1'))?.runs[0];

  expect(old).toMatchObject({ state: 'failed', note: expect.stringContaining('need updating') });

  // Once failed it stays failed: a later Start doesn't try it again.
  await openMac(there);
  expect((await tower.split.startSplit('PROJ-1'))?.runs[0]?.state).toBe('failed');
}, 30_000);

test('a part on another instance stops there', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];

  await tower.split.stopRun('PROJ-1', 'API part');
  expect((await itemOf(mac, run?.instance?.key ?? '')).item?.runOf?.state).toBe('stopped');
}, 30_000);

test('a part counts as stopped here when its instance can not be reached', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);

  await tower.split.startSplit('PROJ-1');
  peers.delete(MAC);

  const stopped = await tower.split.stopRun('PROJ-1', 'API part');

  expect(stopped?.runs[0]).toMatchObject({
    state: 'stopped',
    note: expect.stringContaining("Mac didn't answer"),
  });
}, 30_000);

test("the Run stage stays closed while a part's branch can't come home", async () => {
  const { folder, tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const [run] = (await tower.split.startSplit('PROJ-1'))?.runs ?? [];
  const key = run?.instance?.key ?? '';

  // The run's work is in a checkout of another repository, which its branch can't come from.
  const elsewhere = join(folder, 'elsewhere');

  git(folder, 'clone', '-q', there, elsewhere);
  git(elsewhere, 'remote', 'set-url', 'origin', 'git@github.com:acme/other.git');
  git(elsewhere, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(elsewhere, 'a.txt'), 'two\n');
  git(elsewhere, 'commit', '-q', '-am', 'The API part');

  const { id } = await itemOf(mac, key);

  await mac.harness.commit(async (tx) => {
    const item = await requireItem(tx, id ?? ('' as never));

    item.branch = 'PROJ-1-api';
    item.workspace = elsewhere;
  }, context);
  await eventually(
    async () => (await tower.conversations.snapshot('PROJ-1')).ticket.runsWaiting?.length,
  );
  await settle(tower, 'PROJ-1');
  await tower.conversations.message('PROJ-1', 'Tell API part: Use v2.', 'followUp', 'owner-1', []);

  await eventually(async () =>
    (await tower.split.readSplit('PROJ-1'))?.runs[0]?.note?.includes('another repository'),
  );

  expect((await tower.split.readSplit('PROJ-1'))?.runs[0]?.state).toBe('working');
  expect((await tower.conversations.snapshot('PROJ-1')).ticket.stage).toBe('run');
}, 60_000);
