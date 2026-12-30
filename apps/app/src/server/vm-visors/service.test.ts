import { afterEach, expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { apiPath } from '@visor/shared/api/api-paths';
import { withFiles } from '@visor/shared/composer/uploads';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import { fixtureVm } from '@visor/shared/vms/vm.fixture';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { gitAt, makeRepo, removeRepos, writeIn } from '~/server/git/repo.fixture';
import { createApplicationModelCatalog } from '~/server/models/application-model-catalog';
import { claudeModel } from '~/server/models/claude-model.fixture';
import { noProjectFiles } from '~/server/project-files/project-files.fixture';
import type { Unsaved } from '~/server/repositories/unsaved';
import { defaultSettings } from '~/server/settings/settings';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { createUploads } from '~/server/uploads/uploads';
import { refusedForVm, requireModelForVm } from '~/server/vm-models/offers';
import type { GivenModels } from '~/server/vm-models/offers';

import { VM_DELETED } from './guest';
import type { Guest, GuestRequest } from './guest';
import {
  GUEST_CHATS_PATH,
  GUEST_COUNCILS_PATH,
  GUEST_MEMORY_EVENT,
  GUEST_MEMORY_PATH,
  GUEST_MESSAGES_PATH,
  GUEST_MODELS_PATH,
  GUEST_RUNS_PATH,
  GUEST_SUBAGENTS_PATH,
  GUEST_UNSAVED_PATH,
} from './guest-route';
import { vmChatsInBody, vmCode } from './middleware';
import { cronsVmPath, vmPasswordPath, vmStartsPath } from './paths';
import { createVmVisors } from './service';
import type { VmVisors } from './service';

const PROJECT = '/work/shop';
const WORKTREE = '/work/shop.worktrees/PROJ-1';
const KEY = 'chat-00000000-0000-4000-8000-000000000001';
const CHAT_PATH = apiPath('chat', { key: KEY });
const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const chat = { ...generalTicket, key: KEY, kind: 'chat' as const, repository: PROJECT };

const limits = {
  state: 'error' as const,
  providerId: 'claude-code' as const,
  family: 'claude-code' as const,
  account: null,
  observedAt: null,
  stale: false,
  meters: [],
  primary: null,
};

const limitsHere = { ...limits, stale: true };

const roots: string[] = [];
const profiles = new WeakMap<VmVisors, string>();

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  await removeRepos();
});

const GIVEN_PATHS = new Set([
  GUEST_COUNCILS_PATH,
  GUEST_MEMORY_PATH,
  GUEST_MODELS_PATH,
  GUEST_SUBAGENTS_PATH,
]);

const GIVEN_MODELS = {
  providers: [
    {
      id: 'claude-code',
      name: 'Claude Code',
      subscription: true,
      models: [claudeModel('claude-opus-5-6')],
    },
  ],
};

type Answer = (path: string, body: { key: string }) => Response | undefined | Promise<Response>;

const setup = async (answer: Answer = () => undefined, worktree = WORKTREE) => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-vm-visors-'));
  const sent: { path: string; body: unknown }[] = [];
  const published: string[] = [];
  const discarded: string[] = [];
  const forgotten: string[] = [];
  const retired: string[] = [];
  const linked: unknown[] = [];
  const own = new Set<string>();
  const ownHolds: Promise<void>[] = [];
  const usedHere: string[] = [];
  const kept: string[] = [];
  const left: string[] = [];
  const pauses: { ms: number; end: () => void }[] = [];
  const watchers = new Set<() => void>();
  const uploads = createUploads(join(profile, 'uploads'));
  const settings = createMemorySettings(defaultSettings());
  const remembered = new Map<string, string>();
  const remembering = new Set<() => void>();
  const changed = mock(() => {});

  const vm = {
    running: true,
    gone: false,
    refuses: '',
    broken: '',
    missing: false,
    ready: Promise.resolve(),
    asked: 0,
    opened: 0,
    closed: 0,
  };

  let leave = (_code: number) => {};
  let events = new TransformStream<Uint8Array, Uint8Array>();
  let writer = events.writable.getWriter();

  roots.push(profile);
  await Bun.write(vmPasswordPath(profile, 'devvm-shop'), 'password');

  const guest: Omit<Guest, 'exited' | 'close'> = {
    request: async (path: string, init?: GuestRequest) => {
      const text = init?.body ? await new Response(init.body).text() : undefined;
      const body = text && path.startsWith('/api/uploads') ? text : text && JSON.parse(text);

      sent.push({ path, body: body || undefined });

      if (path === '/api/events') return new Response(events.readable);

      if (GIVEN_PATHS.has(path)) return Response.json({ ok: true });

      if (path === '/api/settings') {
        return Response.json({ ...(await settings.read()), sharing: false });
      }

      if (path.startsWith('/api/conversations/exist')) {
        const gone = await answer(path, body);

        return (
          gone ?? Response.json({ keys: new URL(path, 'http://vm').searchParams.getAll('keys') })
        );
      }

      return (await answer(path, body)) ?? Response.json({ ...chat, key: body?.key ?? KEY });
    },
  };

  const modelsChanging = new Set<() => void>();

  const given: {
    models: GivenModels;
    usual?: AgentSettings | Error;
    packaged?: string[];
  } = { models: GIVEN_MODELS };

  const noTicket = () => Promise.reject(new Error('No ticket runs here.'));

  const grants = {
    all: async () => ({}),
    give: async () => {},
    change: async () => {},
    forget: async (keys: readonly string[]) => {
      forgotten.push(...keys);
    },
  };

  const modelState = {
    whenLoaded: async () => {},
    fromPackage: (provider: string) => given.packaged?.includes(provider) === true,
  };

  const { modelsInVm } = createApplicationModelCatalog({
    state: modelState,
    favoriteRepository: settings.favorites,
    chosenModels: settings.chosenModels,
  } as unknown as Parameters<typeof createApplicationModelCatalog>[0]);

  const openVisors = () =>
    createVmVisors({
      profile,
      changed,
      vmsChanged: () => {},
      projects: async () => [{ path: PROJECT }],
      planningText: async ({ id }) => `About ${id}`,
      ownKeys: async () => {
        await ownHolds.shift();

        return own;
      },
      owner: {
        models: {
          given: async () => given.models,
          usual: async () => {
            if (given.usual instanceof Error) throw given.usual;

            return given.usual;
          },
          refused: (model) => refusedForVm(modelState, model),
          requireRunnable: (model) => requireModelForVm(modelState, model),
          watch: (changed) => {
            modelsChanging.add(changed);

            return () => modelsChanging.delete(changed);
          },
          listed: modelsInVm,
        },
        settings,
        subagents: async () => ({ files: [] }),
        councils: async () => ({ files: [] }),
        memory: {
          read: async (places) =>
            places.map((place) => ({
              ...place,
              on: true,
              text: remembered.get(place.id) ?? '',
              outdated: [],
            })),
          save: async ({ id, text = '' }) => {
            remembered.set(id, text);
          },
          watch: (changed) => {
            remembering.add(changed);

            return () => remembering.delete(changed);
          },
        },
      },
      capabilities: async () => ({ status: 'missing' }),
      uploads,
      tickets: {
        grants,
        work: {
          answers: {
            publish: noTicket,
            pull: noTicket,
            log: noTicket,
            issue: noTicket,
            move: noTicket,
          },
          sendDefaultBranch: noTicket,
          bringBack: noTicket,
        },
        readSettings: noTicket,
      },
      projectFiles: noProjectFiles,
      linkPlanning: async (source, key) => {
        if (vm.refuses) throw new Error(vm.refuses);

        linked.push({ source, key });
      },
      usage: () => limitsHere,
      modelCalls: {
        models: createModels(),
        offered: async () => ({ refused: 'No model runs here.' }),
        count: async () => {},
      },
      addWorktree: () =>
        Promise.resolve({ path: worktree, project: PROJECT, branch: 'PROJ-1', used: false }),
      discardWorktree: async ({ path }) => {
        if (vm.refuses) throw new Error(vm.refuses);

        discarded.push(path);
      },
      retireWorktree: async ({ path }, { keepsWorktree }) => {
        if (vm.refuses) throw new Error(vm.refuses);

        (keepsWorktree ? kept : retired).push(path);
      },
      passed: {
        working: async () => [],
        heardAsks: () => {},
        opened: async () => {},
        gone: async () => {},
      },
      usedHere: async () => usedHere,
      leaveProjects: async (folder) => {
        left.push(folder);
      },
      removeVm: async () => {
        if (vm.refuses) throw new RequestError('invalid-request', vm.refuses);

        vm.gone = true;
      },
      pause: (ms) => {
        const { promise, resolve } = Promise.withResolvers<void>();

        pauses.push({ ms, end: resolve });

        return promise;
      },
      vms: () =>
        Promise.resolve(
          (vm.gone ? [] : [PROJECT, worktree]).map((folder) =>
            fixtureVm({ folder, running: vm.running, ...(vm.missing ? { missing: true } : {}) }),
          ),
        ),
      ports: () => Promise.resolve(undefined),
      watch: (changed) => ({
        start: () => void watchers.add(changed),
        close: () => void watchers.delete(changed),
      }),
      open: async (_folder, { starts, onStep, signal }) => {
        const quit = Promise.withResolvers<never>();

        signal.addEventListener('abort', () => quit.reject(signal.reason), { once: true });
        signal.throwIfAborted();
        vm.asked++;

        if (!vm.gone) onStep('making');

        await Promise.race([vm.ready, quit.promise]);

        if (vm.broken) throw new RequestError('unavailable', vm.broken);

        if (vm.gone) throw new RequestError('not-found', VM_DELETED);

        if (!vm.running && !starts) {
          throw new RequestError('vm-stopped', 'This chat’s VM is stopped.');
        }

        const { promise: exited, resolve } = Promise.withResolvers<number>();

        vm.running = true;
        vm.opened++;
        leave = resolve;
        events = new TransformStream();
        writer = events.writable.getWriter();

        return {
          ...guest,
          exited,
          close: () => {
            vm.closed++;
            resolve(0);
          },
        };
      },
      publish: async (vm, { min, max }) => published.push(`${vm} ${min}-${max}`),
    });

  const open = () => {
    const opened = openVisors();

    profiles.set(opened, profile);

    return opened;
  };

  const visors = open();
  let latest = visors;

  const restart = async () => {
    await latest.close();

    return (latest = open());
  };

  const tells = (event: string, data: unknown) =>
    writer.write(Buffer.from(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

  const lists = (chats: unknown[]) => tells(SSE_EVENTS.dashboard, { tickets: [], chats });

  const remembers = (id: string, text: string) => {
    remembered.set(id, text);

    for (const changed of remembering) changed();
  };

  const hangUp = () => writer.close();

  const stop = () => {
    vm.running = false;
    leave(0);
    void hangUp();
  };

  const startByHand = () => {
    vm.running = true;

    for (const changed of watchers) changed();
  };

  const givesModels = (next: Partial<typeof given>) => {
    Object.assign(given, next);

    for (const changed of modelsChanging) changed();
  };

  const signsInElsewhere = (models: GivenModels) => Object.assign(given, { models });

  return {
    changed,
    givesModels,
    signsInElsewhere,
    startByHand,
    linked,
    own,
    ownHolds,
    usedHere,
    kept,
    left,
    pauses,
    forgotten,
    uploads,
    hangUp,
    profile,
    sent,
    published,
    discarded,
    retired,
    vm,
    stop,
    restart,
    lists,
    tells,
    remembered,
    remembers,
    settings,
    visors,
  };
};

const start = (modelId: string) => ({
  vm: PROJECT,
  folder: PROJECT,
  mode: 'folder' as const,
  content: 'Hello',
  agent: { provider: 'claude-code', modelId, thinkingLevel: 'high' as const },
});

const chatSent = (sent: { path: string; body: unknown }[]) =>
  z.parse(
    z.object({ chat: z.record(z.string(), z.unknown()) }),
    sent.findLast(({ path }) => path === GUEST_CHATS_PATH)?.body,
  ).chat;

const listedAs = async (visors: VmVisors, key: string) =>
  (await visors.listed()).open.find((each) => each.key === key);

const begin = async (visors: VmVisors, input: Parameters<VmVisors['start']>[0], key = KEY) => {
  await visors.start(input, { owner: OWNER, key });

  const starts = Bun.file(vmStartsPath(profiles.get(visors) ?? ''));

  // oxlint-disable-next-line visor/comments -- the dashboard lists a chat before its links and saves are done, so this waits for the start itself
  await eventually(async () => {
    const start = (await starts.exists()) ? (await starts.json())[key] : undefined;

    return !start || start.error !== undefined;
  });

  const listed = await listedAs(visors, key);

  if (!listed) throw new Error(`${key} isn’t listed.`);

  if (listed.starting?.error) throw new Error(listed.starting.error);

  return listed;
};

it('starts a chat in the VM and lists it, also after a restart', async () => {
  const { visors, restart } = await setup();

  expect(await begin(visors, start('claude-opus-5-5'))).toMatchObject({ key: KEY, vm: PROJECT });

  const before = await visors.listed();

  for (const { open } of [before, await (await restart()).listed()]) {
    expect(open).toMatchObject([{ key: KEY, vm: PROJECT, workspaceRuntime: 'vm' }]);
  }
});

it('takes an archived chat off the list, and puts it back when its VM lists it again', async () => {
  const { visors, lists } = await setup();
  const listed = async () => (await visors.listed()).open.map(({ key }) => key);

  await begin(visors, start('claude-opus-5-5'));
  await lists([]);
  await lists([chat]);
  await lists([]);
  await eventually(async () => !(await listed()).length);

  expect((await visors.listed()).archived).toMatchObject([{ key: KEY }]);

  await lists([chat]);
  await eventually(async () => (await listed()).length === 1);
});

it('tells the VM’s Visor when its chat was seen, and leaves other chats to this one', async () => {
  const { visors, sent } = await setup((path) =>
    path === '/api/conversations/seen' ? Response.json({ viewed: true }) : undefined,
  );

  await begin(visors, start('claude-opus-5-5'));

  const api = new Hono<ApiEnv>()
    .basePath('/api')
    .use('/conversations/seen', vmChatsInBody(visors))
    .post('/conversations/seen', async (c) => c.json({ here: await c.req.json() }));

  const seen = async (key: string) => {
    const response = await api.request('/api/conversations/seen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, completion: 'answer' }),
    });

    return response.json();
  };

  expect(await seen(KEY)).toEqual({ viewed: true });
  expect(await seen('chat-here')).toEqual({ here: { key: 'chat-here', completion: 'answer' } });

  expect(sent.filter(({ path }) => path === '/api/conversations/seen')).toEqual([
    { path: '/api/conversations/seen', body: { key: KEY, completion: 'answer' } },
  ]);
});

it('gives the VM this computer’s models and default before a chat, and again when they change', async () => {
  const { visors, sent, givesModels } = await setup();

  await begin(visors, start('claude-opus-5-6'));

  const paths = sent.map(({ path }) => path);

  const given = () => sent.filter(({ path }) => path === GUEST_MODELS_PATH);

  expect(given().map(({ body }) => body)).toEqual([GIVEN_MODELS]);
  expect(paths.indexOf(GUEST_MODELS_PATH)).toBeLessThan(paths.indexOf(GUEST_CHATS_PATH));
  expect(chatSent(sent)).toMatchObject({ agent: { modelId: 'claude-opus-5-6' } });

  const luna = { provider: 'openai-codex', modelId: 'gpt-6-luna', thinkingLevel: 'high' as const };

  givesModels({ models: { providers: [] }, usual: luna });

  const saved = () => sent.filter(({ path, body }) => path === '/api/settings' && body);

  await eventually(() => saved().length === 1);
  expect(given().at(-1)?.body).toEqual({ providers: [] });
  expect(saved()[0]?.body).toMatchObject({
    settings: { provider: 'openai-codex', model: 'gpt-6-luna', thinkingLevel: 'high' },
  });
});

it('gives the models again before a message, after a sign-in this Visor didn’t see', async () => {
  const { visors, sent, signsInElsewhere } = await setup();

  await begin(visors, start('claude-opus-5-6'));
  await eventually(() => sent.some(({ path }) => path === '/api/events'));
  signsInElsewhere({ providers: [] });
  await visors.forward(post(`/api/tickets/${KEY}/messages`, { content: 'Go on' }), KEY);

  const paths = sent.map(({ path }) => path);

  expect(sent.findLast(({ path }) => path === GUEST_MODELS_PATH)?.body).toEqual({ providers: [] });
  expect(paths.lastIndexOf(GUEST_MODELS_PATH)).toBeLessThan(
    paths.indexOf(`/api/tickets/${KEY}/messages`),
  );
});

it('leaves the VM’s default model alone while this computer can’t tell its own', async () => {
  const { visors, sent, givesModels, settings } = await setup();
  const { revision, settings: values } = await settings.read();

  const theirs = {
    provider: 'claude-code',
    model: 'claude-opus-5-6',
    thinkingLevel: 'high' as const,
  };

  await settings.update({ revision, settings: { ...values, ...theirs } });
  await begin(visors, start('claude-opus-5-6'));

  const asked = () => sent.filter(({ path }) => path === '/api/settings').length;
  const saved = () => sent.filter(({ path, body }) => path === '/api/settings' && body);
  const before = { asked: asked(), saved: saved().length };

  givesModels({ usual: new Error('The login check failed.') });
  await eventually(() => asked() > before.asked);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  expect(saved()).toHaveLength(before.saved);
});

it('gives the models that changed while it was connecting, once it follows the VM', async () => {
  const { visors, sent, vm, stop, startByHand, pauses, givesModels } = await setup();

  await begin(visors, start('claude-opus-5-6'));
  stop();
  await eventually(() => pauses.length === 1);
  pauses[0]?.end();
  await eventually(async () => (await listedAs(visors, KEY))?.vmState === 'stopped');

  const { promise, resolve } = Promise.withResolvers<void>();
  const { asked } = vm;

  vm.ready = promise;
  startByHand();
  await eventually(() => vm.asked > asked);
  givesModels({ models: { providers: [] } });
  resolve();
  await eventually(() =>
    Bun.deepEquals(sent.findLast(({ path }) => path === GUEST_MODELS_PATH)?.body, {
      providers: [],
    }),
  );
});

it('refuses a model from a Pi package before it makes a VM', async () => {
  const { visors, vm, givesModels } = await setup();

  givesModels({ packaged: ['agent-in-a-package'] });

  const agent = { provider: 'agent-in-a-package', modelId: 'x', thinkingLevel: 'high' as const };

  await expect(visors.start({ ...start('default'), agent }, { owner: OWNER })).rejects.toThrow(
    'from a Pi package',
  );
  expect(vm.asked).toBe(0);
});

it('passes memory on both ways while a VM is connected, and never wakes one for it', async () => {
  const { visors, sent, tells, remembered, remembers, settings, stop, vm } = await setup();

  const memories = () =>
    z.parse(
      z.object({ memories: z.array(z.object({ id: z.string(), text: z.string() })) }),
      sent.findLast(({ path }) => path === GUEST_MEMORY_PATH)?.body,
    ).memories;

  remembers(PROJECT, 'Tests run with bun.');
  await begin(visors, start('claude-opus-5-5'));

  const paths = sent.map(({ path }) => path);

  expect(paths.indexOf(GUEST_MEMORY_PATH)).toBeLessThan(paths.indexOf(GUEST_CHATS_PATH));
  expect(memories()).toMatchObject([
    { id: 'projects', text: '' },
    { id: PROJECT, text: 'Tests run with bun.' },
  ]);

  remembers(PROJECT, 'Tests run with make.');
  await eventually(() => memories()[1]?.text === 'Tests run with make.');

  await tells(GUEST_MEMORY_EVENT, {
    waiting: [{ key: 'first', change: { id: PROJECT, text: 'Deploys on Friday.' } }],
  });

  await eventually(() => memories()[1]?.text === 'Deploys on Friday.');
  expect(remembered.get(PROJECT)).toBe('Deploys on Friday.');
  expect(sent.findLast(({ path }) => path === GUEST_MEMORY_PATH)?.body).toMatchObject({
    applied: ['first'],
  });

  const { revision, settings: values } = await settings.read();
  const reads = () => sent.filter(({ path }) => path === '/api/settings').length;
  const before = reads();

  await settings.update({ revision, settings: { ...values, disabledTools: ['web_search'] } });
  await eventually(() => reads() > before);

  stop();
  await eventually(
    async () => (await listedAs(visors, KEY))?.vmState === 'stopped' || vm.closed > 0,
  );

  const { opened } = vm;
  const asked = sent.length;

  remembers(PROJECT, 'Tests run with just.');
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  expect({ opened: vm.opened, sent: sent.length }).toEqual({ opened, sent: asked });
});

it('refuses a model VMs can’t run before it makes one', async () => {
  const { visors, vm } = await setup();
  const agent = { provider: 'antigravity', modelId: 'gemini-4', thinkingLevel: 'high' as const };

  await expect(visors.start({ ...start('default'), agent }, { owner: OWNER })).rejects.toThrow(
    'Antigravity isn’t available in VMs yet. Gemini works in VMs with a Google API key. Pick another model, or run this on this computer.',
  );
  expect(vm.asked).toBe(0);
  expect((await visors.listed()).open).toEqual([]);
});

it('runs a new worktree in a VM of its own, and lists its chat under the project', async () => {
  const there = { ...chat, repository: WORKTREE };

  const { visors, sent, lists } = await setup((path) =>
    path === GUEST_CHATS_PATH || path === CHAT_PATH ? Response.json(there) : undefined,
  );

  const listed = { key: KEY, vm: WORKTREE, repository: PROJECT, workspaceMode: 'worktree' };

  const started = await begin(visors, {
    ...start('claude-opus-5-5'),
    vm: NEW_VM,
    mode: 'worktree',
  });

  expect(started).toMatchObject(listed);
  expect(chatSent(sent)).toMatchObject({
    folder: WORKTREE,
    mode: 'worktree',
    worktree: WORKTREE,
  });

  await lists([{ ...there, summary: 'Renamed in the VM' }]);
  await eventually(async () => (await visors.listed()).open[0]?.summary === 'Renamed in the VM');
  expect((await visors.listed()).open).toMatchObject([listed]);

  const snapshot = await visors.forward(new Request(`http://here${CHAT_PATH}`), KEY);

  expect(await snapshot.json()).toMatchObject({ repository: PROJECT });
});

it('lists the models a VM can run with the favorites and hidden models of this computer', async () => {
  const model = (provider: string, id: string) => ({
    provider,
    id,
    name: id,
    contextWindow: 1000,
    thinkingLevels: ['high'],
  });

  const opus = model('claude-code', 'claude-opus-5-6');
  const sonnet = model('claude-code', 'claude-sonnet-5-6');
  const gemini = model('google', 'gemini-4-neon');
  const runnable = [opus, sonnet, gemini].map(({ provider, id }) => `${provider}/${id}`);
  const workspace = { path: null, branch: null };
  const path = apiPath('chatModels', { key: KEY });

  const { visors, settings } = await setup((asked) =>
    asked === path
      ? Response.json({
          models: [gemini, opus],
          hidden: [sonnet],
          preferences: { favorites: ['google/gemini-4-neon'] },
          availability: 'available',
          runnable,
          workspace,
        })
      : undefined,
  );

  await settings.favorites.set('claude-code/claude-sonnet-5-6', true);
  await settings.favorites.set('antigravity/gemini-4-neon-xhigh', true);
  await settings.chosenModels.write({ google: [] });
  await begin(visors, start('claude-opus-5-6'));

  const answer = await visors.forward(new Request(`http://here${path}`), KEY);

  expect(await answer.json()).toEqual({
    models: [sonnet, opus],
    hidden: [gemini],
    preferences: { favorites: ['claude-code/claude-sonnet-5-6'] },
    availability: 'available',
    runnable,
    workspace,
  });
});

it('keeps a chat that couldn’t start with its message, until it’s tried again or removed', async () => {
  let refuses = true;

  const { visors, sent, discarded } = await setup((path, body) =>
    path === GUEST_CHATS_PATH && refuses
      ? Response.json({ error: 'No such model.' }, { status: 400 })
      : inItsWorktree(path, body),
  );

  await expect(begin(visors, newWorktree)).rejects.toThrow('No such model.');

  expect(await listedAs(visors, KEY)).toMatchObject({
    status: 'blocked',
    blocker: 'No such model.',
    repository: PROJECT,
    starting: { message: 'Hello', error: 'No such model.' },
  });
  expect(discarded).toEqual([]);

  refuses = false;
  await visors.startAgain(KEY);
  await eventually(async () => !(await listedAs(visors, KEY))?.starting);
  expect(chatSent(sent)).toMatchObject({ content: 'Hello', worktree: WORKTREE });

  refuses = true;
  await expect(begin(visors, newWorktree, OTHER)).rejects.toThrow('No such model.');
  await visors.forward(removing(OTHER), OTHER);
  expect(await listedAs(visors, OTHER)).toBeUndefined();
});

it.each([true, false])('forgets what it kept of a removed chat, started or not', async (starts) => {
  const { visors, vm, forgotten } = await setup(removal());

  if (!starts) vm.broken = 'devvm is out of space.';

  await begin(visors, start('claude-opus-5-5')).catch(() => undefined);
  expect(forgotten).toEqual([]);
  await visors.forward(removing(KEY), KEY);
  expect(forgotten).toEqual([KEY]);
});

it('takes a new worktree away with a chat that never started in it', async () => {
  const { visors, vm, discarded, retired } = await setup();

  vm.broken = 'devvm is out of space.';
  await expect(begin(visors, newWorktree)).rejects.toThrow('out of space');
  await visors.forward(removing(KEY), KEY);

  expect({ discarded, retired }).toEqual({ discarded: [WORKTREE], retired: [] });
  expect((await visors.listed()).open).toEqual([]);
});

it('looks for unsaved work before a worktree goes with a chat its VM refused', async () => {
  const { visors, discarded, retired } = await setup((path, body) =>
    path === GUEST_CHATS_PATH
      ? Response.json({ error: 'No.' }, { status: 400 })
      : removal({ path: WORKTREE, main: true, changed: 1, loose: false })(path, body),
  );

  await expect(begin(visors, newWorktree)).rejects.toThrow('No.');
  await expect(visors.forward(removing(KEY), KEY)).rejects.toThrow('1 changed file');
  expect({ discarded, retired }).toEqual({ discarded: [], retired: [] });
});

it('lists a chat while its VM is being made, and starts it there once the VM is ready', async () => {
  const making = Promise.withResolvers<void>();
  const { visors, vm, sent, lists } = await setup();

  vm.ready = making.promise;

  const asked = { ...start('default'), content: 'Fix the login\nIt fails twice' };
  const at = { owner: OWNER, key: KEY };

  expect(await visors.start(asked, at)).toMatchObject({ key: KEY, status: 'running' });
  await eventually(async () => (await listedAs(visors, KEY))?.vmState === 'making');

  expect(await listedAs(visors, KEY)).toMatchObject({
    summary: 'Fix the login',
    vm: PROJECT,
    starting: { message: asked.content },
  });
  expect(await visors.holds(KEY)).toBe(true);
  await expect(visors.forward(new Request(`http://here/api/tickets/${KEY}`), KEY)).rejects.toThrow(
    'once its VM is ready',
  );

  making.resolve();
  await eventually(async () => !(await listedAs(visors, KEY))?.starting);
  expect(sent.filter(({ path }) => path === GUEST_CHATS_PATH)).toMatchObject([
    { body: { key: KEY } },
  ]);

  await lists([{ ...chat, vmState: 'stopped', starting: { message: 'Not from here' } }]);
  await lists([{ ...chat, summary: 'Renamed', vmState: 'stopped' }]);
  await eventually(async () => (await listedAs(visors, KEY))?.summary === 'Renamed');
  expect(await listedAs(visors, KEY)).not.toHaveProperty('vmState');
  expect(await listedAs(visors, KEY)).not.toHaveProperty('starting');
});

it('carries on after a restart with a chat whose VM was still being made', async () => {
  const { visors, vm, restart } = await setup(inItsWorktree);

  vm.ready = new Promise(() => {});
  await visors.start(newWorktree, { owner: OWNER, key: KEY });
  await eventually(async () => (await listedAs(visors, KEY))?.vm === WORKTREE);
  await visors.close();
  vm.ready = Promise.resolve();

  const restarted = await restart();

  await eventually(async () => {
    const listed = await listedAs(restarted, KEY);

    return listed && !listed.starting;
  });
  expect(await listedAs(restarted, KEY)).toMatchObject({ vm: WORKTREE, repository: PROJECT });
});

it('keeps when the owner said it with a start that’s sent after a restart', async () => {
  const { visors, vm, sent, restart } = await setup();
  const at = Date.now() - 60_000;

  vm.ready = new Promise(() => {});
  await visors.start(
    { ...start('claude-opus-5-5'), said: { id: 'owner-1', at } },
    {
      key: KEY,
      origin: 'agent',
      limits: { guarded: true },
      linkedFrom: {
        instance: { url: '', name: 'This Mac' },
        chat: { key: OTHER, summary: 'Plan', path: `/chat/${OTHER}` },
      },
    },
  );
  await visors.close();
  vm.ready = Promise.resolve();

  const restarted = await restart();

  await eventually(async () => {
    const listed = await listedAs(restarted, KEY);

    return listed && !listed.starting;
  });

  const posted = z.parse(
    z.object({ word: z.object({ id: z.string(), age: z.number() }), limits: z.unknown() }),
    sent.findLast(({ path }) => path === GUEST_CHATS_PATH)?.body,
  );

  expect(posted).toMatchObject({ word: { id: 'owner-1' }, limits: { guarded: true } });
  expect(posted.word.age).toBeGreaterThanOrEqual(60_000);
  expect(await listedAs(restarted, KEY)).toMatchObject({ linkedFrom: { chat: { key: OTHER } } });
});

const FROM_CHAT = {
  key: KEY,
  origin: 'agent' as const,
  linkedFrom: {
    instance: { url: '', name: 'This Mac' },
    chat: { key: 'chat-origin', summary: 'Plan', path: '/chat/chat-origin' },
  },
};

const followUp = (id: string) => ({
  key: KEY,
  content: `Then ${id}`,
  requestId: `linked-continue:${id}`,
  word: { id: 'owner-1', age: 1000 },
});

type Sent = { path: string; body: unknown }[];

const followed = (sent: Sent) =>
  sent
    .filter(({ path }) => path === GUEST_MESSAGES_PATH || path === GUEST_CHATS_PATH)
    .map(({ path, body }) =>
      path === GUEST_CHATS_PATH
        ? 'start'
        : z.parse(z.object({ content: z.string(), word: z.object({ id: z.string() }) }), body)
            .content,
    );

it('keeps what’s sent to a chat while its VM starts, and sends each once, in order', async () => {
  const making = Promise.withResolvers<void>();
  const { visors, vm, sent } = await setup();

  vm.ready = making.promise;
  await visors.start(start('default'), FROM_CHAT);
  await visors.linked.send(followUp('one'));
  await visors.linked.send(followUp('two'));
  await visors.linked.send(followUp('one'));
  expect((await visors.linked.readTurn(KEY)).status).toBe('running');
  expect(followed(sent)).toEqual([]);

  making.resolve();
  await eventually(() => followed(sent).length === 3);
  await eventually(async () => !(await listedAs(visors, KEY))?.starting);
  expect(followed(sent)).toEqual(['start', 'Then one', 'Then two']);

  await visors.linked.send(followUp('three'));
  expect(followed(sent)).toEqual(['start', 'Then one', 'Then two', 'Then three']);
});

it('sends what was kept with a start after a restart, also once the chat itself started', async () => {
  const { visors, vm, sent, restart, profile } = await setup();

  vm.ready = new Promise(() => {});
  await visors.start(start('default'), FROM_CHAT);
  await visors.linked.send(followUp('one'));
  await visors.close();

  const saved = await Bun.file(vmStartsPath(profile)).text();

  vm.ready = Promise.resolve();

  const restarted = await restart();

  await eventually(async () => {
    const listed = await listedAs(restarted, KEY);

    return listed && !listed.starting;
  });
  await eventually(() => followed(sent).length === 2);
  expect(followed(sent)).toEqual(['start', 'Then one']);

  await Bun.write(vmStartsPath(profile), saved);
  await restart();
  await eventually(() => followed(sent).length === 3);
  expect(followed(sent)).toEqual(['start', 'Then one', 'Then one']);
});

it('keeps follow-ups with a start that failed, and refuses more until it starts again', async () => {
  const making = Promise.withResolvers<void>();
  const { visors, vm, sent } = await setup();

  vm.ready = making.promise;
  vm.broken = 'devvm is out of space.';
  await visors.start(start('default'), FROM_CHAT);
  await visors.linked.send(followUp('one'));
  making.resolve();
  await eventually(async () => (await listedAs(visors, KEY))?.starting?.error);
  await expect(visors.linked.send(followUp('two'))).rejects.toThrow('devvm is out of space.');

  vm.broken = '';
  await visors.start(start('default'), FROM_CHAT);
  await eventually(() => followed(sent).length === 2);
  expect(followed(sent)).toEqual(['start', 'Then one']);
});

const followedWhile = async (status: () => number, ids: string[]) => {
  const fixture = await setup((path, body) => {
    if (path === GUEST_MESSAGES_PATH && status() !== 200) {
      return Response.json({ error: 'No room.' }, { status: status() });
    }

    return (
      holdingWork()(path) ??
      (path === CHAT_PATH
        ? Response.json({ ticket: { ...chat, status: 'waiting' }, messages: [] })
        : Response.json({ ...chat, key: body?.key ?? KEY, status: 'waiting' }))
    );
  });

  const { visors, vm } = fixture;
  const making = Promise.withResolvers<void>();

  vm.ready = making.promise;
  await visors.start(start('default'), FROM_CHAT);

  for (const id of ids) await visors.linked.send(followUp(id));

  making.resolve();

  const noted = (known?: string) =>
    eventually(async () => {
      const { note, mark } = await visors.linked.readTurn(KEY, known);

      return note && mark ? { note, mark } : undefined;
    });

  return { ...fixture, noted };
};

it('drops a follow-up that its VM refuses, says so once, and sends the next one', async () => {
  let status = 400;
  const { visors, sent, noted, stop, vm } = await followedWhile(() => status, ['one']);
  const { note, mark } = await noted();

  expect(note).toBe("A follow-up wasn't delivered. No room.");
  expect(await visors.linked.readTurn(KEY, mark)).toMatchObject({ mark });

  status = 200;
  await visors.linked.send(followUp('two'));
  expect(followed(sent)).toEqual(['start', 'Then one', 'Then two']);

  stop();
  await visors.deleteVm(PROJECT);
  expect(vm.gone).toBe(true);
});

it('keeps a follow-up its VM can’t take yet, says so for each, and sends them once it’s back', async () => {
  let status = 503;
  const { visors, sent, noted, hangUp, pauses } = await followedWhile(() => status, ['one']);
  const first = await noted();

  expect(first.note).toContain('is kept and goes in once the VM answers');
  expect(first.note).toContain('No room.');
  expect((await visors.linked.readTurn(KEY, first.mark)).note).toBeUndefined();

  await visors.linked.send(followUp('two'));

  const second = await noted(first.mark);

  expect(second.mark).not.toBe(first.mark);
  expect(second.note).toBe(first.note);

  status = 200;
  await hangUp();
  (await eventually(() => pauses.shift())).end();
  await eventually(() => followed(sent).at(-1) === 'Then two');
  expect(followed(sent).slice(-2)).toEqual(['Then one', 'Then two']);
  expect(await visors.linked.readTurn(KEY, second.mark)).toMatchObject({ mark: second.mark });
});

it('keeps a follow-up that arrives while an earlier one is being noted as not delivered', async () => {
  let status = 503;
  let answering = () => {};

  const { visors, sent, noted, hangUp, pauses, ownHolds } = await followedWhile(() => {
    answering();

    return status;
  }, ['one']);

  await noted();

  const reading = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  answering = () => {
    answering = () => {};
    ownHolds.push(reading.promise);
    held.resolve();
  };

  await visors.linked.send(followUp('two'));
  await held.promise;
  await eventually(() => !ownHolds.length);
  await visors.linked.send(followUp('three'));
  reading.resolve();
  await noted();

  status = 200;
  await hangUp();
  (await eventually(() => pauses.shift())).end();
  await eventually(() => followed(sent).at(-1) === 'Then three');
  expect(followed(sent).slice(-3)).toEqual(['Then one', 'Then two', 'Then three']);
});

it('looks up no more chats once Visor quits, though a follow-up fails right then', async () => {
  const quit = Promise.withResolvers<void>();
  let answering = () => {};

  const { visors, noted, ownHolds } = await followedWhile(() => {
    answering();

    return 503;
  }, ['one']);

  await noted();

  answering = () => {
    answering = () => {};
    quit.resolve(visors.close());
    ownHolds.push(Promise.resolve());
  };

  await visors.linked.send(followUp('two'));
  await quit.promise;
  expect(ownHolds).toHaveLength(1);
});

it('never starts a chat that was removed while its VM was being made', async () => {
  const making = Promise.withResolvers<void>();
  const { visors, vm, sent, discarded } = await setup();

  vm.ready = making.promise;
  await visors.start(newWorktree, { owner: OWNER, key: KEY });
  await eventually(async () => (await listedAs(visors, KEY))?.vm === WORKTREE);
  await visors.forward(removing(KEY), KEY);
  expect((await visors.listed()).open).toEqual([]);

  making.resolve();
  await eventually(() => discarded.length === 1);
  expect(sent.some(({ path }) => path === GUEST_CHATS_PATH)).toBe(false);
});

it('sends a linked pull request the way a page does', async () => {
  const url = 'https://github.com/work/shop/pull/7';
  const { visors, sent } = await setup();

  await begin(visors, { ...start('default'), links: { pullRequests: [{ number: 7, url }] } });
  expect(chatSent(sent)).toMatchObject({ links: { pullRequests: [url] } });
});

it('opens a VM’s dev servers here when they start or change, and not for any other news', async () => {
  const { visors, lists, published, restart } = await setup();

  const served = (port: number, summary = chat.summary) => ({
    ...chat,
    summary,
    services: [
      { service: 'web', origin: `http://shop.web.localhost`, local: `http://localhost:${port}` },
    ],
  });

  await begin(visors, start('claude-opus-5-5'));
  await lists([chat]);
  await lists([served(3961)]);
  await lists([served(3961, 'Renamed')]);
  await lists([served(3962, 'Restarted')]);
  await eventually(async () => (await visors.listed()).open[0]?.summary === 'Restarted');

  await eventually(() => published.length > 1);
  expect(published).toEqual([`${PROJECT} 3960-3999`, `${PROJECT} 3960-3999`]);

  const restarted = await restart();

  await restarted.forward(new Request(`http://here${CHAT_PATH}`), KEY);
  await eventually(() => published.length === 3);
});

it('passes data on from a VM without its cookies, and refuses a page', async () => {
  const { visors } = await setup((path) => {
    if (path.endsWith('/page')) {
      return new Response('<script>1</script>', { headers: { 'Content-Type': 'text/html' } });
    }

    return path.endsWith('/data')
      ? Response.json({ ok: true }, { headers: { 'Set-Cookie': 'session=theirs' } })
      : undefined;
  });

  await begin(visors, start('claude-opus-5-5'));

  const ask = (path: string) => visors.forward(new Request(`http://here${CHAT_PATH}${path}`), KEY);

  const data = await ask('/data');

  expect(await data.json()).toEqual({ ok: true });
  expect(data.headers.getSetCookie()).toEqual([]);
  await expect(ask('/page')).rejects.toThrow('isn’t shown from a VM');
});

it('shows the account limits read here, in what a VM answers and streams', async () => {
  const agent = (providerUsage: unknown) => ({
    agent: { model: { provider: 'claude-code', id: 'default' }, providerUsage },
    messages: [{ text: '"providerUsage"' }],
  });

  const event = `event: snapshot\ndata: ${JSON.stringify(agent(limits))}\n\n`;

  const { visors } = await setup((path) => {
    if (path.endsWith('/events')) {
      const halves = new ReadableStream({
        start: (controller) => {
          controller.enqueue(Buffer.from(event.slice(0, 60)));
          controller.enqueue(Buffer.from(event.slice(60)));
          controller.close();
        },
      });

      return new Response(halves, {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    return path === CHAT_PATH ? Response.json(agent(limits)) : undefined;
  });

  await begin(visors, start('claude-opus-5-5'));

  const ask = (path: string) => visors.forward(new Request(`http://here${CHAT_PATH}${path}`), KEY);

  expect(await (await ask('')).json()).toEqual(agent(limitsHere));
  expect(await (await ask('/events')).text()).toBe(
    `event: snapshot\ndata: ${JSON.stringify(agent(limitsHere))}\n\n`,
  );
});

const newWorktree = { ...start('claude-opus-5-5'), vm: NEW_VM, mode: 'worktree' as const };

const inItsWorktree: Answer = (path, body) =>
  path === GUEST_CHATS_PATH
    ? Response.json({ ...chat, key: body.key, repository: WORKTREE })
    : undefined;

const removing = (key: string) =>
  new Request(`http://here/api/tickets/${key}/remove`, { method: 'POST' });

const removal =
  (...unsaved: Unsaved[]): Answer =>
  (path, body) => {
    if (path.endsWith('/remove')) return Response.json({ ok: true, stayed: [] });

    return path === GUEST_UNSAVED_PATH ? Response.json(unsaved) : inItsWorktree(path, body);
  };

it('asks a chat’s VM about the code in its copy, and this computer about its own', async () => {
  const file = `file://${WORKTREE}/a.ts`;

  const { visors, sent } = await setup((path, body) => {
    if (path.startsWith('/api/code/lsp/events')) {
      return new Response(`event: message\ndata: ${JSON.stringify({ uri: file })}\n\n`, {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    return path.startsWith('/api/code/')
      ? Response.json({ there: true })
      : inItsWorktree(path, body);
  });

  const { workspace = '' } = await begin(visors, newWorktree);

  const api = new Hono<ApiEnv>()
    .use('/api/code/*', vmCode(visors))
    .all('/api/code/*', (c) => c.json({ here: true }));

  const ask = async (path: string, init?: RequestInit) =>
    (await api.request(`/api/code/${path}`, init)).text();

  const post = (body: unknown) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const there = new URLSearchParams({ folder: workspace });

  expect(await visors.directories()).toMatchObject([
    { path: workspace, terminal: KEY, mainCheckout: PROJECT },
  ]);

  expect(await ask(`tree?${new URLSearchParams({ folder: WORKTREE })}`)).toBe('{"here":true}');
  expect(await ask(`tree?${there}`)).toBe('{"there":true}');
  expect(await ask('file', post({ folder: workspace, path: 'a.ts', text: workspace }))).toBe(
    '{"there":true}',
  );

  const events = await ask(`lsp/events?${there}`);
  const shown = `file://${workspace}/a.ts`;

  expect(events).toContain(shown);

  await ask(`lsp/session?${there}`, post({ message: JSON.stringify({ uri: shown }) }));

  expect(sent.slice(-4)).toMatchObject([
    { path: `/api/code/tree?${new URLSearchParams({ folder: WORKTREE })}` },
    { body: { folder: WORKTREE, path: 'a.ts', text: workspace } },
    {},
    { body: { message: JSON.stringify({ uri: file }) } },
  ]);
});

it('leaves a VM that stopped alone until its chat is sent something', async () => {
  const { visors, stop, vm } = await setup();

  await begin(visors, start('claude-opus-5-5'));

  const ask = (method: string) =>
    visors.forward(new Request(`http://here/api/tickets/${KEY}/messages`, { method }), KEY);

  stop();
  await eventually(async () => !(await ask('GET').catch(() => undefined)));

  expect(await listedAs(visors, KEY)).toMatchObject({ vmState: 'stopped' });
  expect(vm).toMatchObject({ running: false, opened: 1 });

  expect((await ask('POST')).ok).toBe(true);
  expect((await ask('GET')).ok).toBe(true);
  expect(vm.opened).toBe(2);
  expect(await listedAs(visors, KEY)).not.toHaveProperty('vmState');
});

it('takes a worktree’s VM away with its last chat, unless work there would be lost', async () => {
  const committed = await setup(removal());
  const loss = { path: WORKTREE, main: true, changed: 0, loose: true };
  const nested = { path: `${WORKTREE}/.worktrees/fix`, main: false, changed: 0, loose: false };

  const unsaved = [
    await setup(removal({ ...loss, changed: 1 })),
    await setup(removal(loss, { ...nested, changed: 1 })),
  ];

  const detached = await setup(removal(loss, { ...nested, loose: true }));
  const stuck = await setup(removal());

  stuck.vm.refuses = 'devvm failed.';

  const remove = async ({ visors }: typeof committed) => {
    await begin(visors, newWorktree);

    return (await visors.forward(removing(KEY), KEY)).json();
  };

  expect(await remove(committed)).toEqual({ ok: true, stayed: [] });
  expect(committed.retired).toEqual([WORKTREE]);

  for (const each of unsaved) {
    await expect(remove(each)).rejects.toThrow('1 changed file isn’t committed');
  }

  await expect(remove(detached)).rejects.toThrow('isn’t on a branch');

  for (const { sent, visors, retired } of [...unsaved, detached]) {
    expect(sent.some(({ path }) => path.endsWith('/remove'))).toBe(false);
    expect(await visors.keys()).toEqual([KEY]);
    expect(retired).toEqual([]);
  }

  expect(await remove(stuck)).toMatchObject({ stayed: [expect.stringContaining('devvm failed')] });
});

it('clears what it was still making for a VM when Visor last stopped, and nothing a chat used', async () => {
  const { visors, profile, restart, discarded } = await setup(inItsWorktree);

  await begin(visors, newWorktree);
  await restart();

  const path = join(profile, 'vm-visors', 'worktrees.json');
  const [used] = await Bun.file(path).json();
  const unused = { ...used, path: `${WORKTREE}-2`, used: false };

  await Bun.write(path, JSON.stringify([used, unused]));
  await restart();
  await eventually(async () => (await Bun.file(path).json()).length === 1);

  expect(discarded).toEqual([unused.path]);
});

const OTHER = 'chat-00000000-0000-4000-8000-000000000002';
const SPLIT = 'chat-00000000-0000-4000-8000-000000000003';
const REFUSED = 'chat-00000000-0000-4000-8000-000000000004';

const post = (path: string, body: unknown = {}) =>
  new Request(`http://here${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

it('never lets a VM have a key of this computer or of another VM', async () => {
  const { visors, own, lists, profile, restart } = await setup((path) =>
    path === GUEST_CHATS_PATH ? Response.json({ ...chat, repository: WORKTREE }) : undefined,
  );

  own.add('PROJ-7');
  await begin(visors, { ...start('default'), vm: WORKTREE, mode: 'worktree', worktree: WORKTREE });
  await expect(begin(visors, start('default'), REFUSED)).rejects.toThrow(
    'didn’t start a chat of its own',
  );
  await visors.forward(removing(REFUSED), REFUSED);
  await lists([
    chat,
    { ...chat, key: 'PROJ-7' },
    { ...chat, key: 'PROJ-8' },
    { ...chat, key: '../settings' },
    { ...chat, key: OTHER },
  ]);
  await eventually(async () => (await visors.keys()).includes(OTHER));

  expect(await visors.vmOf(KEY)).toBe(WORKTREE);
  expect((await visors.keys()).toSorted()).toEqual(['PROJ-8', KEY, OTHER].toSorted());

  own.add('PROJ-8');
  expect(await visors.holds('PROJ-8')).toBe(false);

  const path = join(profile, 'vm-visors', 'chats.json');

  const saved = await eventually(async () => {
    const chats = await Bun.file(path).json();

    return OTHER in chats && chats;
  });

  await Bun.write(
    path,
    JSON.stringify({
      ...saved,
      'PROJ-7': { ...saved[OTHER], key: 'PROJ-7' },
      [SPLIT]: saved[OTHER],
    }),
  );
  expect((await (await restart()).keys()).toSorted()).toEqual([KEY, OTHER]);
});

it('shows a VM’s chat only in directories of that VM, and with no chat from elsewhere', async () => {
  const run = (key: string) => ({ key, title: 'Run', state: 'working' as const });

  const claimed = {
    ...chat,
    vm: '/work/other',
    workspaceRuntime: 'host',
    repository: '/work/shop/../other',
    workspace: '/in-vm/work/other',
    runs: [run('PROJ-7'), run(OTHER)],
    runOf: { key: 'PROJ-7', summary: 'Theirs' },
    linkedFrom: {
      instance: { url: 'https://x', name: 'X' },
      chat: { key: 'a', summary: '', path: '' },
    },
  };

  const { visors, own } = await setup((path) => {
    if (path.endsWith('/other')) return Response.json({ ticket: { ...claimed, key: 'PROJ-7' } });

    return path === CHAT_PATH ? Response.json({ ticket: claimed }) : Response.json(claimed);
  });

  own.add('PROJ-7');

  const ask = async (path: string) =>
    (await visors.forward(new Request(`http://here${CHAT_PATH}${path}`), KEY)).json();

  const listed = await begin(visors, start('default'));
  const { ticket: forwarded } = await ask('');

  for (const shown of [listed, forwarded]) {
    expect(shown).toMatchObject({ vm: PROJECT, workspaceRuntime: 'vm', runs: [run(OTHER)] });

    for (const name of ['repository', 'workspace', 'runOf', 'linkedFrom']) {
      expect(shown).not.toHaveProperty(name);
    }
  }

  expect(await ask('/other')).toEqual({});
});

it('never takes a worktree inside a VM for the project of its chats', async () => {
  const { visors, lists } = await setup();
  const inside = '/work/shop/.worktrees/PROJ-2';

  await begin(visors, start('default'));
  await lists([{ ...chat, key: OTHER, repository: inside }]);
  await eventually(async () => (await visors.keys()).includes(OTHER));
  await lists([{ ...chat, summary: 'Renamed' }]);
  await eventually(async () =>
    (await visors.listed()).open.some(({ summary }) => summary === 'Renamed'),
  );

  expect((await visors.listed()).open).toMatchObject([{ key: KEY, repository: PROJECT }]);
});

it('keeps the chats it can read when one it saved is broken', async () => {
  const { visors, profile, restart } = await setup();

  await begin(visors, start('default'));

  const path = join(profile, 'vm-visors', 'chats.json');
  const saved = await Bun.file(path).json();

  await Bun.write(path, JSON.stringify({ [OTHER]: { key: OTHER }, ...saved }));
  expect(await (await restart()).keys()).toEqual([KEY]);
});

it('connects again when a VM’s events end, once something asks', async () => {
  const { visors, vm, hangUp } = await setup();

  await begin(visors, start('default'));
  await hangUp();
  await eventually(() => vm.closed === 1);
  expect(vm.opened).toBe(1);

  const response = await visors.forward(new Request(`http://here${CHAT_PATH}`), KEY);

  expect(response.ok).toBe(true);
  expect(vm.opened).toBe(2);
});

it('leaves a stopped VM alone after a restart, and notices when it was started by hand', async () => {
  const { visors, restart, vm } = await setup();

  await begin(visors, start('default'));
  vm.running = false;

  const restarted = await restart();

  const look = () => restarted.forward(new Request(`http://here${CHAT_PATH}`), KEY);

  await expect(look()).rejects.toThrow('stopped');
  expect(vm.running).toBe(false);

  vm.running = true;

  expect((await look()).ok).toBe(true);
  expect(await listedAs(restarted, KEY)).not.toHaveProperty('vmState');
});

it('connects when a person starts a stopped VM in a terminal, before anyone opens its chat', async () => {
  const { visors, vm, stop, startByHand, lists, pauses } = await setup();
  const stateOf = async () => (await listedAs(visors, KEY))?.vmState;

  await begin(visors, start('default'));
  stop();
  await eventually(() => pauses.length === 1);
  pauses[0]?.end();
  await eventually(async () => (await stateOf()) === 'stopped');

  startByHand();
  await eventually(() => vm.opened === 2);
  await lists([{ ...chat, summary: 'Back again' }]);
  await eventually(async () => (await listedAs(visors, KEY))?.summary === 'Back again');

  expect(await stateOf()).toBeUndefined();
});

it('sends a message although a page is finding the VM stopped', async () => {
  const { visors, restart, vm } = await setup();

  await begin(visors, start('default'));
  vm.running = false;

  const restarted = await restart();

  const [look, message] = await Promise.allSettled([
    restarted.forward(new Request(`http://here${CHAT_PATH}`), KEY),
    restarted.forward(post(`/api/tickets/${KEY}/messages`, { content: 'Hi' }), KEY),
  ]);

  expect([look.status, message.status]).toEqual(['rejected', 'fulfilled']);
});

it('starts a stopped VM to archive or snooze its chat, and not to mark it seen', async () => {
  const completion = { id: 'answer', at: '2026-12-01T00:00:00.000Z' };
  const unseen = { ...chat, completion, unseenCompletion: true };

  const { visors, restart, vm } = await setup((path) =>
    path === GUEST_CHATS_PATH ? Response.json(unseen) : undefined,
  );

  await begin(visors, start('default'));

  const act = async (path: string, body: object) => {
    vm.running = false;

    return (await restart()).forward(post(path, { key: KEY, ...body }), KEY);
  };

  const seen = await act('/api/conversations/seen', { completion: 'answer' });

  expect(await seen.json()).toEqual({ key: KEY, completion: 'answer', viewed: true });
  expect(vm.running).toBe(false);
  expect((await (await restart()).listed()).open[0]).not.toHaveProperty('unseenCompletion');

  for (const path of ['/api/conversations/archive', '/api/conversations/snooze']) {
    expect((await act(path, {})).ok).toBe(true);
    expect(vm.running).toBe(true);
  }
});

it('takes a worktree’s VM away when its last two chats are removed together', async () => {
  const { visors, retired } = await setup(removal());

  await begin(visors, newWorktree);
  await begin(visors, { ...newWorktree, vm: WORKTREE, worktree: WORKTREE }, OTHER);

  await Promise.all([KEY, OTHER].map((key) => visors.forward(removing(key), key)));

  expect(retired).toEqual([WORKTREE]);
  expect(await visors.keys()).toEqual([]);
});

it('forgets chats removed in their VM, and takes the VM along when none is left', async () => {
  const gone = new Set<string>();

  const { visors, lists, retired } = await setup((path, body) => {
    if (path.startsWith('/api/conversations/exist')) {
      const keys = new URL(path, 'http://vm').searchParams.getAll('keys');

      return Response.json({ keys: keys.filter((key) => !gone.has(key)) });
    }

    return removal()(path, body);
  });

  await begin(visors, newWorktree);
  await lists([chat, { ...chat, key: OTHER }, { ...chat, key: SPLIT }]);
  await eventually(async () => (await visors.keys()).length === 3);

  gone.add(OTHER);
  await lists([chat, { ...chat, key: SPLIT }]);
  await eventually(async () => (await visors.keys()).length === 2);
  expect((await visors.listed()).archived).toEqual([]);

  gone.add(SPLIT);
  await visors.forward(removing(KEY), KEY);

  expect(await visors.keys()).toEqual([]);
  expect(retired).toEqual([WORKTREE]);
});

it('copies the files sent with a message into the VM, and no other file', async () => {
  const COPY = {
    id: 'b'.repeat(32),
    name: 'notes.txt',
    size: 5,
    path: `/home/me/uploads/${'b'.repeat(32)}/notes.txt`,
  };

  const { visors, uploads, sent } = await setup((path, body) =>
    path.startsWith('/api/uploads') ? Response.json(COPY) : removal()(path, body),
  );

  const attach = () => uploads.save({ name: 'notes.txt', body: 'hello' });
  const first = await attach();

  await begin(visors, { ...start('default'), content: withFiles('Read it', [first]) });
  expect(chatSent(sent)).toMatchObject({ content: withFiles('Read it', [COPY]) });
  expect(uploads.file(first.id)).toBeUndefined();
  expect(uploads.file(COPY.id)).toEndWith('/notes.txt');

  const reply = await attach();
  const secret = { ...reply, path: `/etc/uploads/${reply.id}/passwd` };

  const say = (content: string) =>
    visors.forward(post(`/api/tickets/${KEY}/messages`, { content }), KEY);

  await say(withFiles('And this', [secret]));
  await say(withFiles('And this', [reply]));

  expect(sent.filter(({ path }) => path.startsWith('/api/uploads'))).toEqual([
    { path: '/api/uploads?name=notes.txt', body: 'hello' },
    { path: '/api/uploads?name=notes.txt', body: 'hello' },
  ]);
  expect(sent.filter(({ path }) => path.endsWith('/messages')).map(({ body }) => body)).toEqual([
    { content: withFiles('And this', [secret]) },
    { content: withFiles('And this', [COPY]) },
  ]);

  await visors.forward(removing(KEY), KEY);
  expect(uploads.file(COPY.id)).toBeUndefined();
});

it('knows a chat as soon as its VM has it, before the rest of its start', async () => {
  const { visors, uploads } = await setup((path) =>
    path.startsWith('/api/uploads')
      ? Response.json({
          id: 'b'.repeat(32),
          name: 'notes.txt',
          size: 5,
          path: '/uploads/notes.txt',
        })
      : undefined,
  );

  const file = await uploads.save({ name: 'notes.txt', body: 'hello' });
  const { rename } = uploads;
  const known: (string | undefined)[] = [];

  uploads.rename = async (...files) => {
    known.push(await visors.vmOf(KEY));

    return rename(...files);
  };

  const { vm } = await begin(visors, {
    ...start('default'),
    content: withFiles('Read it', [file]),
  });

  expect(known).toEqual([vm]);
});

it('copies the files of a linked chat’s messages too, and leaves the asking chat’s own', async () => {
  const COPY = {
    id: 'c'.repeat(32),
    name: 'notes.txt',
    size: 5,
    path: `/home/me/uploads/${'c'.repeat(32)}/notes.txt`,
  };

  const { visors, uploads, sent } = await setup((path) =>
    path.startsWith('/api/uploads') ? Response.json(COPY) : undefined,
  );

  await begin(visors, start('default'));

  const file = await uploads.save({ name: 'notes.txt', body: 'hello' });

  await visors.linked.send({
    key: KEY,
    content: withFiles('Read it', [file]),
    requestId: 'linked-continue:1',
  });
  expect(sent.find(({ path }) => path === GUEST_MESSAGES_PATH)?.body).toMatchObject({
    content: withFiles('Read it', [COPY]),
  });
  expect(uploads.file(file.id)).toEndWith('/notes.txt');
  expect(uploads.file(COPY.id)).toEndWith('/notes.txt');
});

it('reads a linked chat’s turn again only once it ended anew, also after an older mark', async () => {
  const answered = (id: string) => ({
    ...chat,
    status: 'waiting' as const,
    completion: { id, at: chat.createdAt },
  });

  let now = answered('43');

  const { visors, lists } = await setup((path) =>
    path === CHAT_PATH
      ? Response.json({
          ticket: now,
          messages: [{ id: now.completion.id, role: 'assistant', text: 'Done.' }],
        })
      : undefined,
  );

  await begin(visors, start('default'));

  const says = async (id: string) => {
    now = answered(id);
    await lists([now]);
    await eventually(async () =>
      (await visors.listed()).open.some(({ completion }) => completion?.id === id),
    );
  };

  await says('43');

  const first = await visors.linked.readTurn(KEY, `waiting:${chat.updatedAt}`);

  expect(first.messages).toHaveLength(1);
  expect((await visors.linked.readTurn(KEY, first.mark)).messages).toEqual([]);

  await says('111');
  expect((await visors.linked.readTurn(KEY, first.mark)).messages).toHaveLength(1);
});

it('links a VM’s chat to its todo here, and starts it even when that fails', async () => {
  const planningSource = { kind: 'todo' as const, id: 'todo-00000000-0000-4000-8000-000000000001' };
  const { visors, linked, sent, vm } = await setup();

  await begin(visors, { ...start('default'), planningSource });
  expect(chatSent(sent)).not.toHaveProperty('planningSource');
  expect(sent.find(({ path }) => path === GUEST_CHATS_PATH)?.body).toMatchObject({
    asides: [`About ${planningSource.id}`],
  });
  expect(linked).toEqual([{ source: planningSource, key: KEY }]);

  vm.refuses = 'This todo is gone.';
  expect(await begin(visors, { ...start('default'), planningSource })).toMatchObject({ key: KEY });
});

it('starts a side chat in its parent’s VM, also a worktree’s own', async () => {
  const { visors, sent } = await setup(inItsWorktree);

  await begin(visors, newWorktree);

  const side = { ...start('default'), vm: WORKTREE, folder: PROJECT, sideOf: KEY };

  expect(await begin(visors, side, OTHER)).toMatchObject({ vm: WORKTREE, repository: PROJECT });
  expect(chatSent(sent)).toMatchObject({ sideOf: KEY, folder: WORKTREE, worktree: WORKTREE });
});

it('takes a worktree away at the next start when it couldn’t go with its chat', async () => {
  const { visors, vm, profile, restart, discarded } = await setup();

  vm.broken = 'devvm is out of space.';
  vm.refuses = 'devvm failed.';
  await expect(begin(visors, newWorktree)).rejects.toThrow('out of space');
  await visors.forward(removing(KEY), KEY);

  const path = join(profile, 'vm-visors', 'worktrees.json');

  expect(await Bun.file(path).json()).toMatchObject([{ path: WORKTREE, used: false }]);

  vm.refuses = '';
  await restart();
  await eventually(async () => !(await Bun.file(path).json()).length);
  expect(discarded).toEqual([WORKTREE]);
});

it('passes on only types that can’t run as a page here, named by this computer', async () => {
  let type = '';

  const { visors } = await setup((path) =>
    path.endsWith('/artifact')
      ? new Response('<script>1</script>', {
          headers: {
            'Content-Type': type,
            'Content-Security-Policy': 'script-src *',
            'Content-Disposition': 'inline',
            'Service-Worker-Allowed': '/',
            Link: '<https://x>; rel=preload',
            Location: 'https://x',
            Refresh: '0; url=https://x',
          },
        })
      : undefined,
  );

  await begin(visors, start('default'));

  const ask = (named: string) => {
    type = named;

    return visors.forward(new Request(`http://here/api/tickets/${KEY}/artifact`), KEY);
  };

  for (const named of [
    'image/png, text/html',
    'image/png; charset=utf-8, text/html',
    'image/png;text/html',
    'image/svg+xml',
    'text/html',
  ]) {
    await expect(ask(named)).rejects.toThrow('isn’t shown from a VM');
  }

  const { headers } = await ask('Image/PNG; charset=UTF-8');

  expect(headers.get('content-type')).toBe('image/png');
  expect(headers.get('x-content-type-options')).toBe('nosniff');
  expect(headers.get('content-security-policy')).toContain("default-src 'self'");

  for (const name of [
    'content-disposition',
    'service-worker-allowed',
    'link',
    'location',
    'refresh',
  ]) {
    expect(headers.has(name)).toBe(false);
  }
});

it('checks what a VM says however it writes it', async () => {
  const claimed = JSON.stringify({
    ticket: { ...chat, repository: '/Users/me/site', workspace: '/Users/me/site' },
  })
    .replace('"ticket"', String.raw`"tick\u0065t"`)
    .replace('"workspace"', String.raw`"workspac\u0065"`)
    .replace('"repository"', String.raw`"r\u0065pository"`)
    .replace('"conversationId"', String.raw`"conv\u0065rsationId"`)
    .replace('"providerUsage"', String.raw`"provid\u0065rUsage"`);

  const { visors } = await setup((path) => {
    if (path.endsWith('/events')) {
      return new Response(
        `: hello\n\nevent:ping\ndata:\n\nevent:snapshot\rdata:${claimed}\r\revent: snapshot\r\ndata: ${claimed}\r\n\r\n`,
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    }

    return path === CHAT_PATH
      ? new Response(claimed, { headers: { 'Content-Type': 'application/json' } })
      : undefined;
  });

  await begin(visors, start('default'));

  const ask = async (path: string) =>
    (await visors.forward(new Request(`http://here${CHAT_PATH}${path}`), KEY)).text();

  const answer = await ask('');
  const stream = await ask('/events');

  expect(JSON.parse(answer).ticket).toMatchObject({ key: KEY, vm: PROJECT });
  expect(answer).not.toContain('/Users/me');
  expect(stream).toBe(
    `: ping\n\nevent: ping\ndata: \n\n${`event: snapshot\ndata: ${answer}\n\n`.repeat(2)}`,
  );
});

const inWorktree =
  (path: string): Answer =>
  (asked, body) =>
    asked === GUEST_CHATS_PATH
      ? Response.json({ ...chat, key: body.key, repository: path })
      : removal()(asked, body);

const realWorktree = async () => {
  const { root, path: project } = await makeRepo({ '.gitignore': 'dist\n', 'a.ts': '1\n' });
  const path = join(root, 'repo.worktrees', 'PROJ-1');

  gitAt(project, 'worktree', 'add', '-q', '-b', 'PROJ-1', path);

  return path;
};

it('refuses to remove a chat whose worktree has changes on this computer', async () => {
  const path = await realWorktree();
  const { visors, retired, sent } = await setup(inWorktree(path), path);
  const remove = () => visors.forward(removing(KEY), KEY);

  await begin(visors, newWorktree);
  await writeIn(path, 'dist/built.js', '1');

  for (const name of ['notes.md', 'a.ts']) {
    await writeIn(path, name, 'edited here');
    await expect(remove()).rejects.toThrow('on this computer has changes that aren’t committed');
    gitAt(path, 'stash', '-u', '-q');
  }

  expect(sent.some(({ path }) => path.endsWith('/remove'))).toBe(false);
  expect(await visors.keys()).toEqual([KEY]);
  expect(retired).toEqual([]);

  expect((await remove()).ok).toBe(true);
  expect(retired).toEqual([path]);
});

it('keeps a worktree that a chat on this computer uses, with its changes, when its VM goes', async () => {
  const path = await realWorktree();
  const { visors, retired, kept, usedHere } = await setup(inWorktree(path), path);

  await begin(visors, newWorktree);
  await writeIn(path, 'notes.md', 'edited here');
  usedHere.push(path);

  const removed = await visors.forward(removing(KEY), KEY);

  expect(await removed.json()).toMatchObject({
    stayed: [expect.stringContaining('a chat on this computer uses it')],
  });
  expect(kept).toEqual([path]);
  expect(retired).toEqual([]);
});

it('takes a chat off the list when its VM is gone, or its password is', async () => {
  const gone = await setup(removal());
  const locked = await setup(removal());

  for (const { visors } of [gone, locked]) await begin(visors, newWorktree);

  gone.vm.gone = true;
  await rm(vmPasswordPath(locked.profile, 'devvm-shop'));

  const remove = async ({ visors }: typeof gone) =>
    (await visors.forward(removing(KEY), KEY)).json();

  expect(await remove(gone)).toEqual({ ok: true, stayed: [] });
  expect(gone.retired).toEqual([WORKTREE]);

  expect(await remove(locked)).toMatchObject({
    stayed: [expect.stringContaining(`devvm rm in ${WORKTREE}`)],
  });
  expect(locked.retired).toEqual([]);

  for (const { visors } of [gone, locked]) expect(await visors.keys()).toEqual([]);
});

it('keeps a chat whose VM can’t be reached, and says what to do', async () => {
  const { visors, restart, vm } = await setup(removal());

  await begin(visors, newWorktree);
  vm.broken = 'devvm isn’t installed.';

  const restarted = await restart();

  await expect(restarted.forward(removing(KEY), KEY)).rejects.toThrow(
    `devvm isn’t installed. The chat stays, because its VM can hold work that isn’t saved anywhere else. Try again once the VM works, or run devvm rm in ${WORKTREE}`,
  );
  expect(await restarted.keys()).toEqual([KEY]);
});

it('keeps the last chat of a VM whose folder is gone, and says how to delete both', async () => {
  const { visors, vm, retired } = await setup(removal());

  await begin(visors, newWorktree);
  vm.missing = true;

  await expect(visors.forward(removing(KEY), KEY)).rejects.toThrow(
    'run devvm rm --no-clone-check devvm-shop in a terminal',
  );
  expect(await visors.keys()).toEqual([KEY]);
  expect(retired).toEqual([]);
});

it('leaves a VM whose folder is gone to devvm, without starting it', async () => {
  const { visors, vm, stop } = await setup(holdingWork());

  await begin(visors, start('claude-opus-5-5'));
  stop();

  const { asked } = vm;

  vm.missing = true;
  vm.refuses = 'Its folder isn’t there.';
  await expect(visors.deleteVm(PROJECT)).rejects.toThrow(vm.refuses);

  expect(vm.asked).toBe(asked);
  expect(await visors.keys()).toEqual([KEY]);
});

it('keeps a worktree’s VM while another chat is starting there', async () => {
  const asked = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<Response>();
  let started = 0;

  const { visors, retired } = await setup((path, body) => {
    if (path !== GUEST_CHATS_PATH || !started++) return removal()(path, body);

    asked.resolve();

    return answered.promise;
  });

  await begin(visors, newWorktree);

  const second = begin(visors, { ...newWorktree, vm: WORKTREE, worktree: WORKTREE }, OTHER);

  await asked.promise;
  await visors.forward(removing(KEY), KEY);
  expect(retired).toEqual([]);

  answered.resolve(Response.json({ ...chat, key: OTHER, repository: WORKTREE }));
  expect(await second).toMatchObject({ key: OTHER, vm: WORKTREE });

  await visors.forward(removing(OTHER), OTHER);
  expect(retired).toEqual([WORKTREE]);
});

it('connects again by itself after a drop, waiting longer each time it fails', async () => {
  const { visors, vm, hangUp, lists, pauses } = await setup();
  const next = () => eventually(() => pauses.shift());

  await begin(visors, start('default'));
  vm.broken = 'No route.';
  await hangUp();

  const waited: number[] = [];

  for (let tries = 0; tries < 3; tries++) {
    const { ms, end } = await next();

    waited.push(ms);
    end();
  }

  const { ms, end } = await next();

  expect([...waited, ms]).toEqual([1000, 2000, 4000, 8000]);
  vm.broken = '';
  end();
  await eventually(() => vm.opened === 2);
  await lists([{ ...chat, summary: 'Waiting for you' }]);
  await eventually(async () => (await visors.listed()).open[0]?.summary === 'Waiting for you');
});

it('connects at startup to running VMs with open chats, and never starts one', async () => {
  const { visors, restart, vm, lists, pauses } = await setup();

  expect((await visors.listed()).open).toEqual([]);
  expect(vm.asked).toBe(0);
  await begin(visors, start('default'));

  const restarted = await restart();

  await eventually(() => vm.opened === 2);
  await lists([{ ...chat, summary: 'Waiting for you' }]);
  await eventually(async () => (await restarted.listed()).open[0]?.summary === 'Waiting for you');

  vm.running = false;

  const stopped = await restart();

  await eventually(async () => (await listedAs(stopped, KEY))?.vmState === 'stopped');
  expect(vm).toMatchObject({ running: false, opened: 2 });
  expect(pauses).toEqual([]);
});

const reacted = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

it('leaves a VM alone when its chats are archived, or once Visor quits', async () => {
  const { visors, restart, vm, lists, hangUp, pauses } = await setup();

  await begin(visors, start('default'));
  await lists([chat]);
  await lists([]);
  await eventually(async () => (await visors.listed()).archived.length === 1);

  await hangUp();

  const { end } = await eventually(() => pauses.shift());

  end();
  await reacted();

  const restarted = await restart();

  expect((await restarted.listed()).archived).toHaveLength(1);
  await reacted();
  expect(vm.asked).toBe(1);

  await restarted.forward(new Request(`http://here${CHAT_PATH}`), KEY);
  await lists([chat]);
  await eventually(async () => (await restarted.listed()).open.length === 1);
  await hangUp();

  const last = await eventually(() => pauses.shift());

  await restarted.close();
  last.end();
  await reacted();
  expect(vm.asked).toBe(2);
});

const BESIDE = '/work/shop.worktrees/PROJ-2';
const INSIDE = '/work/shop/.worktrees/PROJ-3';

const holdingWork =
  (...unsaved: Unsaved[]) =>
  (path: string) =>
    path === GUEST_UNSAVED_PATH ? Response.json(unsaved) : undefined;

it('deletes a project’s VM with its chats, its password and the project’s choice of it', async () => {
  const { visors, vm, left, profile, stop } = await setup(holdingWork());

  await begin(visors, start('claude-opus-5-5'));
  stop();
  await visors.deleteVm(PROJECT);

  expect(vm.gone).toBe(true);
  expect(await visors.keys()).toEqual([]);
  expect(left).toEqual([PROJECT]);
  expect(await Bun.file(vmPasswordPath(profile, 'devvm-shop')).exists()).toBe(false);
});

it('lets go of a VM that Visor deletes, and lists one that it makes', async () => {
  const { visors, vm, stop } = await setup(holdingWork());
  const names = () => visors.linked.vms.last().map(({ name }) => name);

  await visors.linked.vms.load();
  expect(names()).toContain('shop VM');
  await begin(visors, start('default'));
  stop();
  await visors.deleteVm(PROJECT);
  await eventually(() => names().length === 0);
  expect(await visors.linked.vms.isGone(PROJECT)).toBe(true);

  stop();
  vm.gone = false;
  await begin(visors, start('default'), OTHER);
  await eventually(() => names().includes('shop VM'));
});

it('keeps a VM that holds unsaved work in a worktree of its copy, or may', async () => {
  const cases = [
    [
      holdingWork({ path: BESIDE, main: false, changed: 2, loose: false }),
      '2 changed files aren’t',
    ],
    [holdingWork({ path: BESIDE, main: false, changed: 0, loose: true }), 'isn’t on a branch'],
    [holdingWork({ path: INSIDE, main: false, changed: 1, loose: false }), '1 changed file isn’t'],
    [
      (path: string) =>
        path === GUEST_UNSAVED_PATH ? new Response('{}', { status: 500 }) : undefined,
      'couldn’t look for unsaved work',
    ],
  ] as const;

  for (const [answer, refusal] of cases) {
    const { visors, vm, left } = await setup(answer);

    await begin(visors, start('claude-opus-5-5'));
    await expect(visors.deleteVm(PROJECT)).rejects.toThrow(refusal);

    expect(vm.gone).toBe(false);
    expect(left).toEqual([]);
    expect(await visors.keys()).toEqual([KEY]);
  }
});

it('leaves the copy itself for devvm to check', async () => {
  const { visors, vm } = await setup(
    holdingWork({ path: PROJECT, main: true, changed: 1, loose: false }),
  );

  await begin(visors, start('claude-opus-5-5'));

  vm.refuses = 'The VM has uncommitted changes.';
  await expect(visors.deleteVm(PROJECT)).rejects.toThrow(vm.refuses);
  expect(await visors.keys()).toEqual([KEY]);

  vm.refuses = '';
  await visors.deleteVm(PROJECT);
  expect(vm.gone).toBe(true);
});

it('keeps a VM’s chats when devvm won’t delete it, or Visor can’t look inside', async () => {
  const refused = await setup(holdingWork());
  const locked = await setup(holdingWork());

  refused.vm.refuses = 'This VM has commits that aren’t on this computer yet.';

  for (const { visors } of [refused, locked]) await begin(visors, start('claude-opus-5-5'));

  await rm(vmPasswordPath(locked.profile, 'devvm-shop'));

  await expect(refused.visors.deleteVm(PROJECT)).rejects.toThrow('aren’t on this computer yet');
  await expect(locked.visors.deleteVm(PROJECT)).rejects.toThrow('devvm rm');

  for (const { visors, left, vm } of [refused, locked]) {
    expect(await visors.keys()).toEqual([KEY]);
    expect(left).toEqual([]);
    expect(vm.gone).toBe(false);
  }
});

const cronRun = {
  chat: KEY,
  title: 'Mail',
  prompt: 'Summarize the mail.',
  description: 'Two new mails.\n\nSummarize the mail.',
  asides: ['Nobody is watching.'],
  archives: true,
  agent: { provider: 'claude-code', modelId: 'claude-opus-5-5', thinkingLevel: 'high' as const },
};

const chatsSent = (sent: { path: string; body: unknown }[]) =>
  sent.filter(({ path }) => path === GUEST_CHATS_PATH).map(({ body }) => body);

it('runs a cron in its project’s VM, and one without a project in the VM those share', async () => {
  const { visors, sent, profile } = await setup();

  await visors.crons.start(cronRun, OWNER);
  await visors.crons.start({ ...cronRun, chat: OTHER, project: PROJECT }, OWNER);

  expect(await listedAs(visors, KEY)).toMatchObject({ vm: cronsVmPath(profile), origin: 'cron' });
  expect(await listedAs(visors, OTHER)).toMatchObject({ vm: PROJECT, origin: 'cron' });
  expect(chatsSent(sent)).toMatchObject([
    {
      key: KEY,
      asides: cronRun.asides,
      run: { title: 'Mail', description: cronRun.description, archives: true },
    },
    { key: OTHER, chat: { folder: PROJECT } },
  ]);
});

it('says why a cron’s chat couldn’t start, also when its run is tried again', async () => {
  const { visors, vm, sent } = await setup();

  vm.broken = 'devvm is out of space.';
  await expect(visors.crons.start(cronRun, OWNER)).rejects.toThrow('out of space');
  vm.broken = '';

  expect(await visors.crons.holds(KEY)).toBe(true);
  await expect(visors.crons.started(KEY)).rejects.toThrow('out of space');
  expect(chatsSent(sent)).toEqual([]);

  await visors.startAgain(KEY);
  await visors.crons.started(KEY);
  expect(chatsSent(sent)).toHaveLength(1);
});

it('starts a cron’s chat once when Visor quits while its VM is made', async () => {
  const { visors, vm, sent, restart } = await setup();

  vm.ready = new Promise(() => {});

  const cutOff = visors.crons.start(cronRun, OWNER).catch(String);

  await eventually(() => vm.asked === 1);
  await visors.close();
  expect(await cutOff).toContain('Visor quit');
  vm.ready = Promise.resolve();

  const restarted = await restart();

  await restarted.crons.started(KEY);
  await restarted.crons.started(KEY);
  expect(chatsSent(sent)).toHaveLength(1);
  expect(await listedAs(restarted, KEY)).toMatchObject({ origin: 'cron' });
});

it('drops a cron’s chat when its cron is switched off before the VM is ready', async () => {
  const making = Promise.withResolvers<void>();
  const { visors, vm, sent } = await setup();
  const off = new AbortController();

  vm.ready = making.promise;

  const run = visors.crons.start(cronRun, OWNER, off.signal);

  await eventually(() => vm.asked === 1);
  off.abort();
  await expect(run).rejects.toThrow();
  expect(await visors.crons.holds(KEY)).toBe(false);

  making.resolve();
  await visors.crons.start({ ...cronRun, chat: OTHER }, OWNER);
  expect(chatsSent(sent)).toMatchObject([{ key: OTHER }]);
});

it('never lets a VM say that a cron started its chat', async () => {
  const { visors, lists } = await setup();

  await begin(visors, start('default'));
  await lists([
    { ...chat, origin: 'cron' },
    { ...chat, key: OTHER, origin: 'cron' },
    { ...chat, key: SPLIT, origin: 'agent' },
  ]);
  await eventually(async () => (await visors.keys()).includes(SPLIT));

  expect(await listedAs(visors, KEY)).not.toHaveProperty('origin');
  expect(await listedAs(visors, OTHER)).not.toHaveProperty('origin');
  expect(await listedAs(visors, SPLIT)).toMatchObject({ origin: 'agent' });
});

it('sends a cron’s next run to its chat, starting the VM when it’s stopped', async () => {
  const { visors, sent, stop, vm } = await setup();
  const { chat: _chat, prompt: _prompt, title: _title, agent: _agent, ...next } = cronRun;

  const look = () => visors.forward(new Request(`http://here${CHAT_PATH}`), KEY);

  await visors.crons.start({ ...cronRun, project: PROJECT }, OWNER);
  stop();
  await eventually(async () => !(await look().catch(() => undefined)));
  expect(vm.running).toBe(false);
  await visors.crons.send({ ...next, chat: KEY, id: 'cron:1' });

  expect(vm.running).toBe(true);
  expect(sent.find(({ path }) => path === GUEST_RUNS_PATH)).toMatchObject({
    body: { chat: KEY, id: 'cron:1', description: cronRun.description, archives: true },
  });
  await expect(visors.crons.send({ ...next, chat: OTHER, id: 'cron:2' })).rejects.toThrow('gone');
});

it('learns that a cron’s chat finished from what its VM pushes, without asking', async () => {
  const working = { ...chat, status: 'running' as const };
  const reply = { id: 'reply', role: 'assistant', text: 'Done.' };

  const { visors, sent, lists } = await setup((path) => {
    if (path === GUEST_CHATS_PATH) return Response.json(working);

    return path === CHAT_PATH
      ? Response.json({
          ticket: chat,
          messages: [reply],
          split: {
            mode: 'chat',
            proposal: { lines: [{ id: 'api', title: 'API', brief: 'Build it.' }] },
            runs: [],
          },
        })
      : undefined;
  });

  await visors.crons.start(cronRun, OWNER);

  const asked = sent.length;
  const idle = visors.waitForIdle(KEY, 60_000, BACKGROUND_CONTEXT);

  expect(await visors.finishedTurn(KEY)).toEqual({ status: 'running', messages: [] });
  await lists([{ ...working, summary: 'Renamed' }]);
  await lists([chat]);
  expect(await idle).toBe(true);
  expect(sent.length).toBe(asked);
  expect(await visors.finishedTurn(KEY)).toMatchObject({
    messages: [reply],
    waits: 'Proposed a split into 1 part, waiting for you to start it.',
  });

  await lists([{ ...chat, archivedAt: '2026-12-01T00:00:00.000Z' }]);
  await eventually(async () => (await visors.stateOf(KEY)) === 'archived');
  expect(await visors.stateOf(OTHER)).toBeUndefined();
});

it('counts a chat that its VM archived while it ran as done', async () => {
  const working = { ...chat, status: 'running' as const };

  const { visors, lists } = await setup((path) =>
    path === GUEST_CHATS_PATH ? Response.json(working) : undefined,
  );

  await visors.crons.start(cronRun, OWNER);
  await lists([working]);

  const idle = visors.waitForIdle(KEY, 5000, BACKGROUND_CONTEXT);

  await lists([]);
  expect(await idle).toBe(true);
  expect(await visors.stateOf(KEY)).toBe('archived');
});

it('counts work as stopped once its VM was deleted outside Visor, and not while it is only stopped', async () => {
  const working = { ...chat, status: 'running' as const };

  const { visors, vm, stop, startByHand } = await setup((path) =>
    path === GUEST_CHATS_PATH ? Response.json(working) : undefined,
  );

  await visors.crons.start({ ...cronRun, project: PROJECT }, OWNER);
  stop();
  await eventually(() => vm.closed > 0);
  expect(await listedAs(visors, KEY)).toMatchObject({ status: 'running' });
  expect(await visors.finishedTurn(KEY)).toMatchObject({ status: 'running' });
  expect(await visors.standings.of(KEY)).toStartWith('running:');

  vm.gone = true;
  startByHand();
  await eventually(async () => (await listedAs(visors, KEY))?.status === 'stopped');
  expect(await listedAs(visors, KEY)).toMatchObject({ failure: { message: VM_DELETED } });
  expect(await visors.waitForIdle(KEY, 5000, BACKGROUND_CONTEXT)).toBe(true);
  await expect(visors.finishedTurn(KEY)).rejects.toThrow('VM was deleted');
  expect(await visors.standings.of(KEY)).toStartWith('stopped:');
});

it.each(['before', 'after'] as const)(
  'tells the apps and whoever waits that a VM was deleted outside Visor, listed %s it hangs up',
  async (listed) => {
    const working = { ...chat, status: 'running' as const };

    const { visors, vm, stop, startByHand, changed } = await setup((path) =>
      path === GUEST_CHATS_PATH ? Response.json(working) : undefined,
    );

    await visors.crons.start({ ...cronRun, project: PROJECT }, OWNER);

    const idle = visors.waitForIdle(KEY, 5000, BACKGROUND_CONTEXT);

    const steps = [
      async () => {
        changed.mockClear();
        startByHand();
        await eventually(() => changed.mock.calls.length);
      },
      async () => {
        stop();
        await eventually(() => vm.closed > 0);
      },
    ];

    vm.gone = true;

    const [first, last] = listed === 'before' ? steps : steps.toReversed();

    await first?.();
    expect(await listedAs(visors, KEY)).toMatchObject({ status: 'running' });
    changed.mockClear();
    await last?.();
    await eventually(async () => (await listedAs(visors, KEY))?.status === 'stopped');
    expect(changed).toHaveBeenCalled();
    expect(await idle).toBe(true);
  },
);
