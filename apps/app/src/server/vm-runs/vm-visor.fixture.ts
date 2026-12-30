import { spyOn } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';

import { gitAt } from '~/server/git/repo.fixture';
import { asOwner, MAC_FLOW, openInstance, peers } from '~/server/orchestration/peer-runs.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_MODELS_PATH } from '~/server/vm-visors/guest-route';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

const textOf = (body: unknown) =>
  typeof body === 'string' || body instanceof FormData ? body : undefined;

const address = 'https://vm.example.test';

type Agent = Parameters<typeof openInstance>[2];

const unused = () => Promise.reject(new Error('No dev server runs here.'));

export const fakeManagedCli = (): ManagedCli => ({
  services: async () => [],
  prepare: async ({ sourceRepo, root, name, branch }) => {
    const workspace = join(root, name);

    gitAt(sourceRepo, 'worktree', 'add', '-q', '-b', branch, workspace);

    return { workspace, branch, baseCommit: gitAt(workspace, 'rev-parse', 'HEAD') };
  },
  start: async () => ({ services: [] }),
  status: async () => ({ running: false, services: [], phone: [] }),
  phone: unused,
  stop: async () => ({ stopped: 0 }),
  remove: unused,
});

export const openVmVisor = async (
  folder: string,
  {
    agent,
    relays,
    managedCli,
  }: {
    agent?: Agent;
    relays?: true;
    managedCli?: ApplicationOptions['managedCli'];
  } = {},
) => {
  const root = join(dirname(folder), 'inside-the-vm');
  const inside = join(root, 'project');

  await mkdir(root);
  gitAt(dirname(folder), 'clone', '-q', folder, inside);
  gitAt(inside, 'remote', 'set-url', 'origin', gitAt(folder, 'remote', 'get-url', 'origin'));

  // oxlint-disable-next-line visor/comments -- Pi's streamProxy uses the global fetch
  // Pi's `streamProxy` calls this VM's own loopback address, which the peers' pretend network lacks.
  if (relays) peers.set('http://127.0.0.1:', (request) => Bun.fetch(request));

  const storage = new MemoryStorage();

  spyOn(storage, 'close').mockResolvedValue(undefined);

  const open = async () => {
    process.env.VISOR_VM_FOLDER = inside;

    const { app } = await openInstance(
      address,
      { orchestrator: false, workflows: [MAC_FLOW] },
      agent,
      {
        linked: false,
        storage,
        ...(managedCli ? { managedCli } : {}),
        ...(relays ? { modelOptions: {} } : { givenModels: { providers: [] } }),
      },
    ).finally(() => {
      delete process.env.VISOR_VM_FOLDER;
    });

    return app;
  };

  let app = await open();

  const state = { running: true, gone: false, broken: '', unlisted: '', opened: 0, opening: 0 };
  const gate: { held?: Promise<void>; answered?: (text: string) => Promise<void> | void } = {};
  const sent: { path: string; text: string }[] = [];
  const watchers = new Set<() => void>();
  let leave = () => {};
  let tunnel = new AbortController();

  const outward = (text: string) => text.replaceAll(inside, folder);

  const request: Guest['request'] = async (path, init) => {
    if (!state.running) throw new RequestError('vm-stopped', 'This VM is stopped.');

    if (path === GUEST_MODELS_PATH && !relays) return Response.json({ ok: true });

    const text = textOf(init?.body);

    const body = typeof text === 'string' ? text.replaceAll(folder, inside) : init?.body;

    sent.push({ path, text: typeof text === 'string' ? text : '' });

    const response = await asOwner(address, path.replace(/^\/api/, ''), {
      ...init,
      ...(body ? { body, duplex: 'half' } : {}),
    });

    await gate.answered?.(typeof text === 'string' ? text : '');

    const type = response.headers.get('content-type') ?? '';

    if (type.includes('event-stream')) {
      return new Response(
        response.body
          ?.pipeThrough(new TextDecoderStream(), { signal: tunnel.signal })
          .pipeThrough(
            new TransformStream<string, string>({
              transform: (chunk, controller) => controller.enqueue(outward(chunk)),
            }),
          )
          .pipeThrough(new TextEncoderStream() as never),
        { status: response.status, headers: response.headers },
      );
    }

    return type.includes('json')
      ? new Response(outward(await response.text()), {
          status: response.status,
          headers: { 'content-type': type },
        })
      : response;
  };

  const outside: NonNullable<ApplicationOptions['vmVisors']> = {
    vms: async () => {
      if (state.unlisted) throw new RequestError('invalid-request', state.unlisted);

      return state.gone
        ? []
        : [
            {
              name: 'devvm-vm',
              folder,
              running: state.running,
              clone: true,
              network: 'internet',
              image: 'base',
            },
          ];
    },
    publish: async () => undefined,
    watch: (changed) => ({
      start: () => void watchers.add(changed),
      close: () => void watchers.delete(changed),
    }),
    open: async (_folder, { starts }) => {
      state.opening += 1;

      if (state.running || starts || state.gone) await gate.held;

      if (state.gone) throw new RequestError('not-found', 'That VM is gone.');

      if (state.broken) throw new RequestError('invalid-request', state.broken);

      if (!state.running && !starts) throw new RequestError('vm-stopped', 'This VM is stopped.');

      const { promise: exited, resolve } = Promise.withResolvers<number>();

      state.running = true;
      state.opened += 1;
      tunnel = new AbortController();
      leave = () => {
        tunnel.abort();
        resolve(0);
      };

      return { request: (path, init) => request(path, init), exited, close: leave };
    },
  };

  const stop = () => {
    state.running = false;
    leave();

    for (const changed of watchers) changed();
  };

  const start = () => {
    state.running = true;

    for (const changed of watchers) changed();
  };

  return {
    get app() {
      return app;
    },
    address,
    folder,
    inside,
    outside,
    state,
    gate,
    start,
    stop,
    restart: async () => {
      stop();
      await app.close();
      app = await open();
      start();
    },
    remove: () => {
      state.gone = true;
      stop();
    },
    sent,
    words: () => sent.map(({ text }) => text).join('\n'),
  };
};

export type VmVisor = Awaited<ReturnType<typeof openVmVisor>>;
