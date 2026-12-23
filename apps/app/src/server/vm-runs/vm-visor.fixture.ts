import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { RequestError } from '@visor/shared/responses';

import { asOwner, git, MAC_FLOW, openInstance } from '~/server/orchestration/peer-runs.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { Guest } from '~/server/vm-visors/guest';

const VM = 'https://vm.example.test';

const textOf = (body: unknown) =>
  typeof body === 'string' || body instanceof FormData ? body : undefined;

export const openVmVisor = async (folder: string) => {
  const root = join(dirname(folder), 'inside-the-vm');
  const inside = join(root, 'project');

  await mkdir(root);
  git(dirname(folder), 'clone', '-q', folder, inside);
  git(inside, 'remote', 'set-url', 'origin', git(folder, 'remote', 'get-url', 'origin'));

  process.env.VISOR_VM_FOLDER = inside;

  const opened = await openInstance(VM, { orchestrator: false, workflows: [MAC_FLOW] }, undefined, {
    linked: false,
  }).finally(() => {
    delete process.env.VISOR_VM_FOLDER;
  });

  const state = { running: true, gone: false, broken: '', opened: 0, opening: 0 };
  const gate: { held?: Promise<void>; answered?: (text: string) => Promise<void> | void } = {};
  const sent: { path: string; text: string }[] = [];
  const watchers = new Set<() => void>();
  let leave = () => {};

  const outward = (text: string) => text.replaceAll(inside, folder);

  const request: Guest['request'] = async (path, init) => {
    if (!state.running) throw new RequestError('vm-stopped', 'This VM is stopped.');

    const text = textOf(init?.body);
    const body = typeof text === 'string' ? text.replaceAll(folder, inside) : init?.body;

    sent.push({ path, text: typeof text === 'string' ? text : '' });

    const response = await asOwner(VM, path.replace(/^\/api/, ''), {
      ...init,
      ...(body ? { body, duplex: 'half' } : {}),
    });

    await gate.answered?.(typeof text === 'string' ? text : '');

    const type = response.headers.get('content-type') ?? '';

    if (type.includes('event-stream')) {
      return new Response(
        response.body
          ?.pipeThrough(new TextDecoderStream())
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
    vms: async () =>
      state.gone
        ? []
        : [
            {
              name: 'devvm-fixture',
              folder,
              running: state.running,
              clone: true,
              network: 'internet',
              image: 'base',
              desktop: false,
            },
          ],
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
      leave = () => resolve(0);

      return { request, exited, close: leave };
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
    app: opened.app,
    folder,
    inside,
    outside,
    state,
    gate,
    start,
    stop,
    remove: () => {
      state.gone = true;
      stop();
    },
    sent,
    words: () => sent.map(({ text }) => text).join('\n'),
  };
};

export type VmVisor = Awaited<ReturnType<typeof openVmVisor>>;
