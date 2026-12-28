import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createModels } from '@earendil-works/pi-ai/models';
import type { Provider } from '@earendil-works/pi-ai/models';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import type { Guest, GuestRequest } from '~/server/vm-visors/guest';
import { createGuestRoutes } from '~/server/vm-visors/guest-route';
import type { ForHost } from '~/server/vm-visors/guest-route';

import { createModelCallAnswers } from './answer-calls';
import { createModelCalls } from './calls';
import type { SessionFacts } from './calls';
import { createGivenModels } from './given';
import { modelsToGive, offeredModel } from './offers';

export const VM = '/work/shop';

const closers: (() => unknown)[] = [];

export const closeRelays = async () => {
  for (const close of closers.splice(0).toReversed()) await close();
};

type Used = Parameters<Parameters<typeof createModelCallAnswers>[0]['count']>[0];

export const openRelay = async (
  providers: readonly Provider[],
  {
    about = {},
    waitMs,
    vm = VM,
    packaged = [],
    gate = (_path, send) => send(),
    count,
  }: {
    about?: Partial<SessionFacts>;
    waitMs?: number;
    vm?: string;
    packaged?: readonly string[];
    gate?: (path: string, send: () => Promise<Response>, init?: GuestRequest) => Promise<Response>;
    count?: (used: Used) => Promise<void>;
  } = {},
) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-vm-models-'));
  const calls = createModelCalls({ pingMs: 5, ...(waitMs ? { waitMs } : {}) });

  const file = join(folder, 'given-models.json');

  const given = createGivenModels(file, {
    calls,
    about: () => ({ fast: false, ...about }),
  });

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: new Hono<ApiEnv>().route(
      '/api',
      createGuestRoutes({ modelCalls: calls } as unknown as ForHost),
    ).fetch,
  });

  const here = createModels();
  const used: Used[] = [];

  for (const provider of providers) here.setProvider(provider);

  const state = {
    models: here,
    whenLoaded: async () => {},
    fromPackage: (id: string) => packaged.includes(id),
  };

  const offers = await modelsToGive(state);

  if (offers) await given.keep(offers, async () => {});

  const inVm = createModels();

  for (const provider of await given.providers()) inVm.setProvider(provider);

  const answers = createModelCallAnswers({
    models: here,
    offered: (model) => offeredModel(state, model),
    count: async (each) => void used.push(each),
    pingMs: 5,
    retryMs: 5,
    ...(count ? { count } : {}),
  });

  const connect = () => {
    const tunnel = new AbortController();

    const request: Guest['request'] = (path, init) =>
      gate(
        path,
        () =>
          fetch(`${server.url.origin}${path}`, {
            ...init,
            signal: AbortSignal.any([tunnel.signal, ...(init?.signal ? [init.signal] : [])]),
          }),
        init,
      );

    const stop = calls.watch(() => answers.hear(vm, { request } as Guest, tunnel.signal));

    return () => {
      stop();
      tunnel.abort();
    };
  };

  closers.push(async () => {
    await answers.close();
    await calls.close();
    await server.stop(true);
    await rm(folder, { recursive: true, force: true });
  });

  return { answers, calls, connect, given, givenText: () => Bun.file(file).text(), inVm, used };
};
