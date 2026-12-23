import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { createCouncilFiles } from '~/server/instructions/council-files';
import { definitionsToGive, keepGivenDefinitions } from '~/server/instructions/given-definitions';
import { createInstructions } from '~/server/instructions/instructions';
import { createInstructionsRoutes } from '~/server/instructions/route';
import { createSubagentFiles } from '~/server/instructions/subagent-files';
import { claudeModel } from '~/server/models/claude-model.fixture';
import { createSettingsRoutes } from '~/server/settings/route';
import { createSettingsFeature } from '~/server/settings/runtime';
import { defaultSettings } from '~/server/settings/settings';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { createAsks } from '~/server/vm-runs/asks';

import type { GuestRequest } from './guest';
import { giveChanged, giveInstructions, giveModels, giveSettings } from './guest-profile';
import { createGuestRoutes, GUEST_COUNCILS_PATH, GUEST_SUBAGENTS_PATH } from './guest-route';
import type { ForHost } from './guest-route';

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

const guestRoutes = (host: Partial<ForHost>) =>
  new Hono<ApiEnv>().route(
    '/api',
    createGuestRoutes({
      peerRuns: {
        runFor: () => Promise.reject(new Error('No run starts here.')),
        execFor: () => Promise.reject(new Error('No command runs here.')),
        bundleFor: () => Promise.reject(new Error('No run is here.')),
      },
      asks: createAsks(),
      places: { keep: async () => undefined },
      reportFor: () => Promise.reject(new Error('No report comes here.')),
      startChat: () => Promise.reject(new Error('No chat starts here.')),
      carryOn: () => Promise.reject(new Error('No chat goes on here.')),
      runs: {
        start: () => Promise.reject(new Error('No cron runs here.')),
        send: () => Promise.reject(new Error('No cron runs here.')),
      },
      keepModels: async () => undefined,
      keepSubagents: async () => undefined,
      keepCouncils: async () => undefined,
      memory: { keep: async () => undefined, watch: () => () => undefined },
      ...host,
    }),
  );

it('gives the VM this computer’s Claude models, and nothing when there are none', async () => {
  const given: unknown[] = [];
  const routes = guestRoutes({ keepModels: async ({ models }) => void given.push(models) });

  const request = async (path: string, init?: GuestRequest) => routes.request(path, init);
  const models = [claudeModel('claude-opus-5-6')];

  await giveModels(request, async () => []);
  await giveModels(request, async () => models);
  expect(given).toEqual([models]);
});

const subagent = (description: string) => `---\ndescription: ${description}\n---\nHelp.`;

it('gives the VM the owner’s own subagents as they load here, and takes away ones that are gone', async () => {
  const pi = join(owners, 'pi');
  const visor = join(owners, 'visor');
  const agents = join(inVm, 'agents');
  let puts = 0;

  const files = createSubagentFiles({
    settings: async () => ({ agentsRoot: pi }),
    profileAgents: visor,
    projects: async () => [],
  });

  const routes = guestRoutes({
    keepSubagents: (given) => {
      puts++;

      return keepGivenDefinitions(agents, given);
    },
  });

  const request = async (path: string, init?: GuestRequest) => routes.request(path, init);

  const give = async () =>
    giveChanged(request, GUEST_SUBAGENTS_PATH, await definitionsToGive(files));

  await Bun.write(join(pi, 'Scout.md'), subagent('Pi scout'));
  await Bun.write(join(pi, 'Coder.md'), subagent('Coder'));
  await Bun.write(join(pi, 'Broken.md'), 'No front matter.');
  await Bun.write(join(visor, 'Scout.md'), subagent('Visor scout'));
  await give();
  await give();

  expect(puts).toBe(1);
  expect((await readdir(agents)).toSorted()).toEqual(['Coder.md', 'Scout.md']);
  expect(await Bun.file(join(agents, 'Scout.md')).text()).toContain('Visor scout');

  await rm(join(pi, 'Coder.md'));
  await give();
  expect(await readdir(agents)).toEqual(['Scout.md']);
});

const council = (description: string) =>
  `---\ndescription: ${description}\nbestOfN:\n  workers:\n    - agent: Reviewer\n---\n$@`;

it('gives the VM the owner’s councils, and none of their other prompts', async () => {
  const pi = join(owners, 'prompts');
  const visor = join(owners, 'councils');
  const councils = join(inVm, 'councils');

  const files = createCouncilFiles({
    folders: { piPrompts: pi, profileCouncils: visor },
    projects: async () => [],
  });

  const routes = guestRoutes({ keepCouncils: (given) => keepGivenDefinitions(councils, given) });
  const request = async (path: string, init?: GuestRequest) => routes.request(path, init);

  await Bun.write(join(pi, 'co', 'co-review.md'), council('Pi review'));
  await Bun.write(join(pi, 'tidy.md'), 'Tidy this file.');
  await Bun.write(join(visor, 'quick.md'), council('Quick look'));
  await giveChanged(request, GUEST_COUNCILS_PATH, await definitionsToGive(files));

  expect((await readdir(councils)).toSorted()).toEqual(['co-review.md', 'quick.md']);
  expect(await Bun.file(join(councils, 'co-review.md')).text()).toBe(council('Pi review'));
});

it('gives the VM the settings that shape an agent, clears cleared ones, and leaves the rest', async () => {
  const theirs = createMemorySettings({ ...defaultSettings(), skillsRoot: '/vm/skills' });

  const actions = createSettingsFeature(
    {
      settings: theirs,
      tools: { applySettings: () => {} },
      promptCache: { apply: () => {} },
      earlySummaries: { apply: () => {} },
      readSettings: async () => (await theirs.read()).settings,
      sharing: false,
    },
    () => {},
    async (next) => next,
  );

  const auth = { metadata: async () => ({}) } as unknown as Parameters<
    typeof createSettingsRoutes
  >[0]['auth'];

  const routes = new Hono<ApiEnv>().route('/api', createSettingsRoutes({ actions, auth }));
  const saved: string[] = [];

  const request = async (path: string, init?: GuestRequest) => {
    if (init?.method) saved.push(init.method);

    return routes.request(path, init);
  };

  const owned = {
    ...defaultSettings(),
    skillsRoot: '/owner/skills',
    provider: 'openai',
    model: 'gpt-6-sol',
    instanceName: 'Study',
  };

  const shaping = {
    disabledTools: ['web_search'],
    disabledSkills: ['tidy'],
    disabledMcpServers: ['linear'],
    summarizeEarly: true,
    promptCache: '5m' as const,
    webFetchProvider: 'direct' as const,
    projectMemoryBudget: 9000,
  };

  const managedPortRange = { min: 4000, max: 4039 };

  await giveSettings(request, { ...owned, ...shaping }, managedPortRange);
  await giveSettings(request, { ...owned, ...shaping });
  expect(saved).toEqual(['PUT']);

  expect((await theirs.read()).settings).toEqual({
    ...defaultSettings(),
    ...shaping,
    skillsRoot: '/vm/skills',
    managedPortRange,
  });

  await giveSettings(request, owned);

  expect((await theirs.read()).settings).toEqual({
    ...defaultSettings(),
    skillsRoot: '/vm/skills',
    managedPortRange,
  });
});
