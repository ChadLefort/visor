import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { createInstructions } from '~/server/instructions/instructions';
import { createInstructionsRoutes } from '~/server/instructions/route';
import { claudeModel } from '~/server/models/claude-model.fixture';

import type { GuestRequest } from './guest';
import { giveInstructions, giveModels } from './guest-profile';
import { createGuestRoutes } from './guest-route';

let owners: string;
let inVm: string;

beforeEach(async () => {
  owners = await mkdtemp(join(tmpdir(), 'visor-owner-'));
  inVm = await mkdtemp(join(tmpdir(), 'visor-in-vm-'));
});

afterEach(async () => {
  await Promise.all([owners, inVm].map((path) => rm(path, { recursive: true, force: true })));
});

it('keeps the VM’s AGENTS.md the same as the owner’s, and writes it only when it changed', async () => {
  const routes = new Hono<ApiEnv>().route(
    '/api',
    createInstructionsRoutes(createInstructions(inVm)),
  );

  const held = Bun.file(join(inVm, 'AGENTS.md'));
  const saved: string[] = [];

  const request = async (path: string, init?: GuestRequest) => {
    if (init?.method) saved.push(init.method);

    return routes.request(path, init);
  };

  await giveInstructions(request, owners);
  expect(await held.exists()).toBe(false);

  await Bun.write(join(owners, 'AGENTS.md'), 'Never use tabs.\n');
  await giveInstructions(request, owners);
  await giveInstructions(request, owners);
  expect(await held.text()).toBe('Never use tabs.');
  expect(saved).toEqual(['POST']);

  await rm(join(owners, 'AGENTS.md'));
  await giveInstructions(request, owners);
  expect(await held.text()).toBe('');
});

it('gives the VM this computer’s Claude models, and nothing when there are none', async () => {
  const given: unknown[] = [];

  const routes = new Hono<ApiEnv>().route(
    '/api',
    createGuestRoutes({
      startChat: () => Promise.reject(new Error('No chat starts here.')),
      runs: {
        start: () => Promise.reject(new Error('No cron runs here.')),
        send: () => Promise.reject(new Error('No cron runs here.')),
      },
      keepModels: async ({ models }) => void given.push(models),
    }),
  );

  const request = async (path: string, init?: GuestRequest) => routes.request(path, init);
  const models = [claudeModel('claude-opus-5-6')];

  await giveModels(request, async () => []);
  await giveModels(request, async () => models);
  expect(given).toEqual([models]);
});
