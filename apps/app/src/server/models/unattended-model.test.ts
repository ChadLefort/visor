import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { ARCHIVED_PAGE } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import { missingReason, modelNeeds } from '@visor/shared/models/model-availability';
import { eventually } from '@visor/testing/eventually.fixture';

import { createNoticeWatch } from '@/server/push/notices';
import { openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { createModelAvailability, noteResponse } from './model-availability';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

// What Codex says once a ChatGPT plan no longer includes the model.
const REFUSAL = "The 'luna' model is not supported when using Codex with a ChatGPT account.";

type GlobalDefaults = { defaultProvider?: string; defaultModel?: string };

// Fixture is the default model, unless the test sets none; Luna answers until it's refused.
const openApp = async (
  defaults: GlobalDefaults = { defaultProvider: 'fixture', defaultModel: 'fixture' },
) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-availability-'));
  const refused = new Set<string>(['luna']);

  const faux = fauxProvider({
    provider: 'fixture',
    models: [
      { id: 'fixture', name: 'Fixture', reasoning: true },
      { id: 'luna', name: 'Luna', reasoning: true },
    ],
  });

  faux.setResponses(
    Array.from(
      { length: 50 },
      () => (_context: unknown, _options: unknown, _state: unknown, model: { id: string }) =>
        refused.has(model.id)
          ? fauxAssistantMessage('', { stopReason: 'error', errorMessage: REFUSAL })
          : fauxAssistantMessage('Done.'),
    ),
  );

  const models = createModels();

  models.setProvider(faux.provider);
  models.setProvider(
    fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini', name: 'Gemini' }] }).provider,
  );

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [folder] },
      database: join(folder, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => defaults,
    },
  });

  cleanup.push(async () => {
    await app.close();
    await rm(folder, { recursive: true, force: true });
  });

  return { app, refused, availability: createModelAvailability(storeOf(app)) };
};

type App = Awaited<ReturnType<typeof openFixtureApplication>>;

const storeOf = (app: App) => ({
  harness: () => app.harness,
  root: () => app.root,
  context: BACKGROUND_CONTEXT,
});

const luna = { provider: 'fixture', modelId: 'luna', thinkingLevel: 'off' as const };

const createCron = (app: App, model = luna) =>
  app.crons.createCron({
    name: 'Morning brief',
    prompt: 'Summarize the day.',
    schedule: { kind: 'interval', every: 1, unit: 'hours' },
    timeZone: 'UTC',
    enabled: false,
    model,
  });

const runNow = async (app: App, id: string) => {
  const [run] = (await app.crons.runCron(id)).runs;

  if (!run) throw new Error('The cron recorded no run.');

  return run;
};

const availabilityOf = (dashboard: Dashboard) =>
  dashboard.modelAvailability ?? { marks: [], fallbacks: [] };

const chatOf = (dashboard: Dashboard, key?: string) =>
  dashboard.chats?.find((chat) => chat.key === key);

// A run's chat wherever it is: a clean run archives itself, which takes it off the dashboard.
const runChat = async (app: App, key?: string) =>
  chatOf(await app.dashboard(), key) ??
  (await app.archived({ keys: [key ?? ''], limit: ARCHIVED_PAGE })).items[0];

test("a refused run marks its model, and the cron's next run falls back once, telling the owner", async () => {
  const { app } = await openApp();
  const cron = await createCron(app);
  const watch = createNoticeWatch();

  watch(await app.dashboard(), new Set());

  // Nothing says Luna can't run yet, so the first run tries it and the provider refuses.
  const first = await runNow(app, cron.id);

  const refused = await eventually(
    async () => availabilityOf(await app.dashboard()).marks.find((mark) => mark.modelId === 'luna'),
    { message: 'The refusal never marked Luna.' },
  );

  expect(refused).toMatchObject({ kind: 'refused', reason: 'fixture refused it (subscription)' });

  // The owner's own chat on Luna won't send to it, and says why.
  await expect(app.models.checkConversationModel(first.chat ?? '')).rejects.toThrow(
    'Luna is unavailable: fixture refused it (subscription). Pick another model.',
  );

  const second = await runNow(app, cron.id);
  const dashboard = await app.dashboard();
  const { fallbacks } = availabilityOf(dashboard);

  expect(second.status).toBe('started');
  expect(chatOf(dashboard, second.chat)?.description).toStartWith(
    'Ran on Fixture because Luna is unavailable: fixture refused it (subscription).',
  );
  expect(dashboard.crons?.find((item) => item.id === cron.id)?.model).toEqual(luna);
  expect(fallbacks).toMatchObject([
    {
      source: `cron:${cron.id}`,
      label: 'Morning brief',
      kind: 'refused',
      ranOn: { modelId: 'fixture', name: 'Fixture' },
    },
  ]);
  expect(modelNeeds(fallbacks)).toMatchObject([
    { kind: 'model', state: 'model', label: 'Morning brief', title: 'Luna is unavailable' },
  ]);

  expect(watch(dashboard, new Set())).toMatchObject([
    { title: 'Morning brief ran on Fixture', path: '/bot?q=Morning%20brief' },
  ]);

  // The same fallback on the next run is old news.
  await runNow(app, cron.id);
  expect(watch(await app.dashboard(), new Set())).toEqual([]);
});

test('a cron set to a model that only answers a chat runs on the default instead, and says so', async () => {
  const { app } = await openApp();

  const cron = await createCron(app, {
    provider: 'antigravity',
    modelId: 'gemini',
    thinkingLevel: 'off',
  });

  const run = await runNow(app, cron.id);

  expect(run.status).toBe('started');
  expect(chatOf(await app.dashboard(), run.chat)?.description).toStartWith(
    "Ran on Fixture because Gemini is unavailable: Antigravity only answers in a chat you're in",
  );
});

test('a model missing from the catalog falls back without a mark, since the catalog knows', async () => {
  const { app } = await openApp();
  const cron = await createCron(app, { ...luna, modelId: 'retired' });
  const run = await runNow(app, cron.id);
  const dashboard = await app.dashboard();
  const { marks, fallbacks } = availabilityOf(dashboard);

  expect(run.status).toBe('started');
  expect(marks).toEqual([]);
  expect(fallbacks).toMatchObject([
    { model: { modelId: 'retired' }, kind: 'missing', reason: missingReason('fixture') },
  ]);
  expect(chatOf(dashboard, run.chat)?.description).toStartWith('Ran on Fixture because retired');

  // A deleted cron's fallback is fixed, so its record goes, not just the row.
  await app.crons.deleteCron(cron.id);
  expect(await app.dashboard()).not.toHaveProperty('modelAvailability');
  expect(Object.keys((await createModelAvailability(storeOf(app)).read()).fallbacks)).toEqual([]);
});

test("with no default model set, a model that can't run falls back to the one a new chat starts on", async () => {
  const { app } = await openApp({});
  const cron = await createCron(app, { ...luna, modelId: 'retired' });
  const run = await runNow(app, cron.id);
  const dashboard = await app.dashboard();
  const { fallbacks } = availabilityOf(dashboard);

  expect(run.status).toBe('started');
  expect(fallbacks).toMatchObject([
    { source: `cron:${cron.id}`, model: { modelId: 'retired' }, ranOn: { modelId: 'fixture' } },
  ]);
  expect(chatOf(dashboard, run.chat)?.description).toStartWith('Ran on Fixture because retired');
});

test('with the default unavailable too, the run stops and says why', async () => {
  const { app, availability } = await openApp();
  const cron = await createCron(app);

  await availability.mark({
    provider: 'fixture',
    modelId: 'luna',
    kind: 'refused',
    reason: 'fixture refused it (subscription)',
    since: new Date().toISOString(),
  });
  await availability.mark({
    provider: 'fixture',
    modelId: 'fixture',
    kind: 'refused',
    reason: 'fixture refused it (no access)',
    since: new Date().toISOString(),
  });

  const run = await runNow(app, cron.id);
  const { fallbacks } = availabilityOf(await app.dashboard());

  expect(run.status).toBe('failed');
  expect(run.error).toBe(
    "Didn't run: Luna is unavailable (fixture refused it (subscription)), and so is your default model, Fixture (fixture refused it (no access)). Pick another model.",
  );
  expect(fallbacks).toMatchObject([{ source: `cron:${cron.id}`, model: { modelId: 'luna' } }]);
  expect(fallbacks[0]?.ranOn).toBeUndefined();
  expect(modelNeeds(fallbacks)).toMatchObject([{ state: 'failing' }]);
});

test("an answer clears its model's mark and fallbacks, and the cron goes back to it", async () => {
  const { app, refused, availability } = await openApp();
  const cron = await createCron(app);

  await availability.mark({
    provider: 'fixture',
    modelId: 'luna',
    kind: 'refused',
    reason: 'fixture refused it (subscription)',
    since: new Date().toISOString(),
  });
  await runNow(app, cron.id);
  expect(availabilityOf(await app.dashboard()).fallbacks).toHaveLength(1);

  // A response from Luna anywhere says it works again.
  await noteResponse(availability, {
    ...fauxAssistantMessage('Back.'),
    provider: 'fixture',
    model: 'luna',
  });
  expect(await app.dashboard()).not.toHaveProperty('modelAvailability');

  refused.clear();

  const run = await runNow(app, cron.id);

  await eventually(async () => (await runChat(app, run.chat))?.completion, {
    message: 'The run on Luna never finished.',
  });
  expect(await app.dashboard()).not.toHaveProperty('modelAvailability');
});

test('a cron moved to another model no longer needs the owner, and Try again clears a refusal', async () => {
  const { app, availability } = await openApp();
  const cron = await createCron(app);

  await availability.mark({
    provider: 'fixture',
    modelId: 'luna',
    kind: 'refused',
    reason: 'fixture refused it (subscription)',
    since: new Date().toISOString(),
  });
  await runNow(app, cron.id);
  expect(availabilityOf(await app.dashboard()).fallbacks).toHaveLength(1);

  await app.crons.editCron(cron.id, {
    name: cron.name,
    prompt: cron.prompt,
    schedule: cron.schedule,
    timeZone: cron.timeZone,
    enabled: false,
    revision: cron.revision,
    model: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' },
  });
  expect(availabilityOf(await app.dashboard()).fallbacks).toEqual([]);

  await app.models.retryModel({ provider: 'fixture', modelId: 'luna' });
  expect(await app.dashboard()).not.toHaveProperty('modelAvailability');
});
