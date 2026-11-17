import { mock, spyOn } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage, type TaskId } from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings';
import { DEFAULT_WORKFLOW, type NamedWorkflow } from '@visor/shared/workflow-config';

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
import { createTaskClock } from '@/server/runtime/task-clock.fixture';
import { createSettingsRepository } from '@/server/settings/repository';
import { BoardDoc, ItemDoc } from '@/server/workflow/documents';

import type { CloneRepository } from './clone';
import { PeerStartsDoc } from './peer-starts';

export const context = BACKGROUND_CONTEXT;
export const TOWER = 'https://visor-tower.example.test';
export const MAC = 'https://visor-mac.example.test';
const ORIGIN = 'git@github.com:acme/site.git';
const cleanups: (() => Promise<void>)[] = [];

/** Closes what a test opened, and puts `fetch` back; each peer test calls it after each test. */
export const closePeers = async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  peers.clear();
  owners.clear();
  delete runGate.held;
  delete runGate.askOnMove;
  mock.restore();
};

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

/** The part Tower splits off by default: to Mac. */
const LINES: readonly JsonObject[] = [
  { title: 'API part', brief: 'Change the API.', instance: 'Mac' },
];

const isRun = (transcript: Transcript) =>
  transcript.messages.some(
    (message) => message.role === 'user' && said(message).includes('one part of'),
  );

/**
 * While `held` is set, every run's turn waits for it, so a test can act while a run is working.
 * With `askOnMove`, a run answers the message asking it to wrap up with a question, so it settles
 * waiting rather than handing back.
 */
export const runGate: { held?: Promise<void>; askOnMove?: true } = {};

const askedToMove = (transcript: Transcript) => {
  const last = lastOf(transcript);

  return last?.role === 'user' && said(last).includes('\nMove: ');
};

/** Runs on either instance ask once and report; Tower's ticket splits as `lines` say. */
const agentFor = (lines?: readonly JsonObject[]) => async (transcript: Transcript) => {
  if (!isRun(transcript)) return towerAgent(transcript, lines);

  await runGate.held;

  if (runGate.askOnMove && askedToMove(transcript))
    return call('ask_question', { question: 'Where should it go?', options: [{ label: 'Mac' }] });

  return macAgent(transcript);
};

// The ticket on Tower splits one part off to Mac, passes the owner's "Tell API part: …" to it,
// and reports the Run stage whenever a report wakes it.
const towerAgent = (transcript: Transcript, lines: readonly JsonObject[] = LINES) => {
  const last = lastOf(transcript);
  const text = said(last);
  const stage = stageOf(transcript);

  const loaded = transcript.messages.some(
    (message) => message.toolName === 'tool_search' && said(message).includes('message_run'),
  );

  if (last?.toolName === 'tool_search' && !text.includes('message_run'))
    return call('propose_split', { lines: [...lines] });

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
/** What a test may set on an instance beyond its settings. */
type Extra = { cloneRepository?: CloneRepository };

export const peers = new Map<string, (request: Request) => Promise<Response> | Response>();

const owners = new Map<string, (path: string, init?: RequestInit) => Promise<Response>>();

/** A request to an instance's API as its signed-in owner, as its own web app makes one. */
export const asOwner = (self: string, path: string, init: RequestInit = {}) => {
  const request = owners.get(self);

  if (!request) throw new Error(`${self} isn't open.`);

  return request(path, init);
};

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
  extra: Extra = {},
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
  const clock = createTaskClock();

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
    now: clock.now,
    // Branches travel through this instance's own folder, never the machine's temp folder.
    transferFolder: local.root,
    ...extra,
  });

  cleanups.push(() => app.close());

  const stopClock = clock.start(app.harness);

  cleanups.push(async () => stopClock());

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(api.close);
  owners.set(self, async (path, init = {}) => {
    const { headers } = await local.login();

    return api.fetch(
      new Request(`${config.origin}/api${path}`, {
        ...init,
        headers: {
          ...Object.fromEntries(headers),
          host: new URL(config.origin).host,
          'content-type': 'application/json',
          ...init.headers,
        },
      }),
    );
  });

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

export const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());

  return ran.stdout.toString().trim();
};

// Tower's checkout of the site, and Mac's own clone of it, both with the same origin remote.
export const checkouts = async () => {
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

export const MAC_FLOW: NamedWorkflow = {
  id: 'mac-flow',
  name: 'Mac flow',
  stages: DEFAULT_WORKFLOW.stages.filter((stage) => ['research', 'implement'].includes(stage.id)),
};

// Mac with Orchestrator off, whose project follows a workflow Tower doesn't have.
export const openMac = async (
  repository: string | undefined,
  change: Partial<SettingsValues> = {},
  extra: Extra = {},
) => {
  const mac = await openInstance(
    MAC,
    { orchestrator: false, workflows: [MAC_FLOW], ...change },
    agentFor(),
    extra,
  );

  if (repository) {
    await seedProjects(mac.app, [repository]);
    await mac.app.projects.editProject({
      path: repository,
      name: 'Site',
      color: 'default',
      icon: 'auto',
      workflow: MAC_FLOW.id,
    });
  }

  peers.set(MAC, mac.serve);

  return mac.app;
};

export const openTower = async (
  repository: string,
  lines?: readonly JsonObject[],
  extra: Extra = {},
) => {
  const tower = await openInstance(
    TOWER,
    { orchestrator: true, workflowDefaultMode: 'auto', jiraProjects: { PROJ: [repository] } },
    agentFor(lines),
    extra,
  );

  peers.set(TOWER, tower.serve);
  await seedProjects(tower.app, [repository]);
  await tower.app.jira.createTicket({ key: 'PROJ-1', summary: 'Split it', description: '' });
  await settle(tower.app, 'PROJ-1');

  return tower.app;
};

export const settle = async (app: Application, key: string) => {
  const id = await app.conversations.conversationId(key);

  await (await app.harness.conversation(id, context))?.waitForIdle(context);

  return app.conversations.snapshot(key);
};

/** Whether every start this instance began for another's run has finished, run or not. */
export const startsSettled = async (app: Application) => {
  const starts = (await app.harness.snapshot(PeerStartsDoc, app.root.id, context))?.clones ?? {};

  for (const { task } of Object.values(starts)) {
    const record = task && (await app.harness.getTask(Number(task) as TaskId, context));

    if (record && record.state.status !== 'terminal') return false;
  }

  return true;
};

export const itemOf = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets[key];

  return { id, item: id ? (await app.harness.snapshot(ItemDoc, id, context))?.item : undefined };
};
