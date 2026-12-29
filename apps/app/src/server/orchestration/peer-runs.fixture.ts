import { afterAll, beforeAll, mock, spyOn } from 'bun:test';
import { cp, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { TaskId } from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import type { NamedWorkflow } from '@visor/shared/workflow/workflow-config';

import { createApiHandler } from '~/server/api/api';
import { createLocalFixture } from '~/server/auth/local.fixture';
import { profilePaths } from '~/server/database/profile-paths';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { savedLinks, signedPost } from '~/server/link/link-state.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import { createSettingsRepository } from '~/server/settings/repository';
import type { KeptUsageRows } from '~/server/usage-history/kept-rows';
import { givenModelsPath } from '~/server/vm-models/given';
import type { GivenModels } from '~/server/vm-models/offers';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

import type { CloneRepository } from './clone';
import { PeerStartsDoc } from './documents';
import type { OrchestrationTimings } from './runtime';

export const context = BACKGROUND_CONTEXT;
export const TOWER = 'https://visor-tower.example.test';
export const MAC = 'https://visor-mac.example.test';
const ORIGIN = 'git@github.com:acme/site.git';
const cleanups: (() => Promise<void>)[] = [];

export const closePeers = async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  peers.clear();
  owners.clear();
  delete runGate.held;
  delete runGate.askOnMove;
  mock.restore();
};

type Message = { role: string; content: unknown; toolName?: string };

export type Transcript = { messages: Message[] };

export const said = (message: Message | undefined) => {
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

const macAgent = (transcript: Transcript) => {
  const last = lastOf(transcript);

  if (last?.toolName === 'stage' && !said(last).includes('## Stage:')) {
    return fauxAssistantMessage('Handed back.');
  }

  if (last?.toolName === 'ask') return fauxAssistantMessage('Waiting.');

  if (!transcript.messages.some((message) => message.toolName === 'ask')) {
    return call('ask', {
      question: 'Which API version?',
      options: [{ label: 'v1' }, { label: 'v2' }],
    });
  }

  const stage = stageOf(transcript);

  return stage
    ? call('stage', {
        action: 'finish',
        stage,
        outcome: 'completed',
        summary: `Finished ${stage}.`,
      })
    : fauxAssistantMessage('Done.');
};

const LINES: readonly JsonObject[] = [
  { title: 'API part', brief: 'Change the API.', instance: 'Mac' },
];

export const RUN_ON_MAC = 'Run on Mac: ';
export const LONG_WORK = 'Work through every file.';
export const LONG_WORK_DONE = 'Worked through every file.';
export const TELL_TWICE = 'Tell API part twice: ';

const isRun = (transcript: Transcript) =>
  transcript.messages.some(
    (message) => message.role === 'user' && said(message).includes('one part of'),
  );

export const runGate: { held?: Promise<void>; askOnMove?: true } = {};

const askedToMove = (transcript: Transcript) => {
  const last = lastOf(transcript);

  return last?.role === 'user' && said(last).includes('\nMove: ');
};

const longWork = ({ messages }: Transcript) => {
  const asked = messages.findLastIndex(({ role }) => role === 'user');

  if (!said(messages[asked]).includes(LONG_WORK)) return undefined;

  return messages.slice(asked).filter(({ role }) => role === 'toolResult').length < 5
    ? call('tool_search', { query: 'runs' })
    : fauxAssistantMessage(LONG_WORK_DONE);
};

export const agentFor = (lines?: readonly JsonObject[]) => async (transcript: Transcript) => {
  if (!isRun(transcript)) return towerAgent(transcript, lines);

  await runGate.held;

  if (runGate.askOnMove && askedToMove(transcript)) {
    return call('ask', { question: 'Where should it go?', options: [{ label: 'Mac' }] });
  }

  return longWork(transcript) ?? macAgent(transcript);
};

const towerAgent = (transcript: Transcript, lines: readonly JsonObject[] = LINES) => {
  const last = lastOf(transcript);
  const text = said(last);
  const stage = stageOf(transcript);

  const loaded = transcript.messages.some(
    (message) => message.toolName === 'tool_search' && said(message).includes('- run:'),
  );

  const asked = said(transcript.messages.findLast(({ role }) => role === 'user'));
  const command = asked.startsWith(RUN_ON_MAC) ? asked.slice(RUN_ON_MAC.length) : undefined;
  const instance = lines[0]?.instance ?? 'Mac';
  const exec = { action: 'exec', instance, ...(command ? { command } : {}) };

  if (last?.toolName === 'tool_search') {
    return call('run', command ? exec : { action: 'start', parts: [...lines] });
  }

  if (last?.role === 'user' && text.startsWith('The command ')) {
    return fauxAssistantMessage('Seen.');
  }

  if (command && last?.role === 'user') {
    return loaded ? call('run', exec) : call('tool_search', { query: 'runs' });
  }

  if (last?.role === 'toolResult' && (last.toolName !== 'stage' || text.includes('Not recorded'))) {
    return fauxAssistantMessage('Waiting.');
  }

  const twice = text.startsWith(TELL_TWICE) ? text.slice(TELL_TWICE.length) : undefined;

  if (twice) {
    const tell = { action: 'message', run: 'API part', message: twice };

    return fauxAssistantMessage([fauxToolCall('run', tell), fauxToolCall('run', tell)], {
      stopReason: 'toolUse',
    });
  }

  const told = transcript.messages.findLast((message) =>
    said(message).startsWith('Tell API part: '),
  );

  if (told && last === told) {
    return loaded
      ? call('run', {
          action: 'message',
          run: 'API part',
          message: said(told).slice('Tell API part: '.length),
        })
      : call('tool_search', { query: 'runs' });
  }

  if (stage === 'research') {
    return call('stage', {
      action: 'finish',
      stage,
      outcome: 'completed',
      summary: 'One part.',
      split: true,
    });
  }

  if (stage === 'split') return call('tool_search', { query: 'runs' });

  if (stage === 'run') {
    return call('stage', { action: 'finish', stage, outcome: 'completed', summary: 'In.' });
  }

  return fauxAssistantMessage('Later.');
};

const LINKS = savedLinks([
  { url: TOWER, name: 'Tower' },
  { url: MAC, name: 'Mac' },
]);

export const towerSigned = (path: string, body: string) =>
  signedPost(LINKS.signer(TOWER), MAC, path, body);

type Extra = {
  cloneRepository?: CloneRepository;
  now?: () => number;
  storage?: MemoryStorage;
  timings?: OrchestrationTimings;
  linked?: false;
  keptUsage?: KeptUsageRows;
  vmVisors?: ApplicationOptions['vmVisors'];
  managedCli?: ApplicationOptions['managedCli'];
  givenModels?: GivenModels;
  modelOptions?: ApplicationOptions['modelOptions'];
};

export const peers = new Map<string, (request: Request) => Promise<Response> | Response>();

const owners = new Map<string, (path: string, init?: RequestInit) => Promise<Response>>();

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
            signal: init?.signal,
          }),
        );
      },
      { preconnect: fetch.preconnect },
    ),
  );

export const openInstance = async (
  self: string,
  change: Partial<SettingsValues>,
  agent: (transcript: Transcript) => unknown = agentFor(),
  { timings, linked, givenModels, ...extra }: Extra = {},
) => {
  const local = await createLocalFixture();

  cleanups.push(local.close);

  const settings = await createSettingsRepository(local.store);

  cleanups.push(async () => settings.close());

  const current = await settings.read();

  await settings.update({
    revision: current.revision,
    settings: { ...current.settings, ...change },
  });

  const config = { ...loadConfig({ PUBLIC_ORIGIN: local.origin }), database: local.database };
  const { options, faux } = createFixtureModels();

  if (givenModels) {
    await Bun.write(
      givenModelsPath(profilePaths(config.database).root),
      JSON.stringify(givenModels),
    );
  }

  faux.setResponses(Array.from({ length: 200 }, () => agent as never));

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    owner: local.owner,
    settings,
    secrets: createMemorySecretRows(linked === false ? {} : { link: LINKS.row(self) }),
    jiraReader: async () => [],
    orchestrationTimings: { pollMs: 50, ...timings },
    transferDirectory: local.root,
    ...extra,
  });

  cleanups.push(() => app.close());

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
          ...Object.fromEntries(new Headers(init.headers)),
        },
      }),
      '127.0.0.1',
    );
  });

  const serve = (request: Request) =>
    api.fetch(
      new Request(request.url.replace(self, config.origin), {
        method: request.method,
        headers: { ...Object.fromEntries(request.headers), host: new URL(config.origin).host },
        body: request.body,
        duplex: 'half',
        signal: request.signal,
      } as RequestInit),
    );

  return { app, serve };
};

export const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    [
      'git',
      ...['user.name=Fixture', 'user.email=fixture@example.test', 'maintenance.auto=false'].flatMap(
        (each) => ['-c', each],
      ),
      ...args,
    ],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());

  return ran.stdout.toString().trim();
};

const createCheckouts = async (directory: string) => {
  const tower = join(directory, 'tower');
  const mac = join(directory, 'mac');

  await mkdir(tower);
  git(tower, 'init', '-q', '-b', 'main');
  await Bun.write(join(tower, 'a.txt'), 'one\n');
  git(tower, 'add', '.');
  git(tower, 'commit', '-q', '-m', 'Start');
  git(directory, 'clone', '-q', tower, mac);

  git(tower, 'remote', 'add', 'origin', ORIGIN);
  git(mac, 'remote', 'set-url', 'origin', ORIGIN);
};

export const holdCheckouts = () => {
  let template: string | undefined;

  beforeAll(async () => {
    template = await realpath(await mkdtemp(join(tmpdir(), 'visor-peer-runs-template-')));
    await createCheckouts(template);
  });
  afterAll(async () => {
    if (template) await rm(template, { recursive: true, force: true });
  });

  return async () => {
    if (!template) throw new Error('Checkouts are copied only inside a test.');

    routePeers();

    const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-peer-runs-')));

    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    await cp(template, directory, { recursive: true });

    return { folder: directory, tower: join(directory, 'tower'), mac: join(directory, 'mac') };
  };
};

export type Checkouts = ReturnType<typeof holdCheckouts>;

export const MAC_FLOW: NamedWorkflow = {
  id: 'mac-flow',
  name: 'Mac flow',
  stages: DEFAULT_WORKFLOW.stages
    .filter((stage) => ['research', 'implement'].includes(stage.id))
    .map((stage) => ({ ...stage, movesJira: stage.id === 'implement' })),
};

export const openMac = async (
  repository: string | undefined,
  change: Partial<SettingsValues> = {},
  extra: Extra = {},
) => {
  const mac = await openInstance(
    MAC,
    { instanceName: 'Mac', orchestrator: false, workflows: [MAC_FLOW], ...change },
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
    {
      instanceName: 'Tower',
      orchestrator: true,
      workflowDefaultMode: 'auto',
      jiraProjects: { PROJ: [repository] },
    },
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
