import { afterEach, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';

import { claudeModel } from '~/server/models/claude-model.fixture';
import { createApplicationModels } from '~/server/models/model-runtime';

import { createGivenModels } from './given';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(folders.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

const GIVEN = {
  providers: [
    {
      id: 'claude-code',
      name: 'Claude Code',
      subscription: true,
      models: [claudeModel('claude-opus-5-6')],
    },
  ],
};

const fileIn = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-given-'));

  folders.push(folder);

  return join(folder, 'given-models.json');
};

type Begin = Parameters<typeof createGivenModels>[1]['calls']['begin'];

const givenAt = (path: string, begin: Begin = () => Promise.reject(new Error()) as never) =>
  createGivenModels(path, { calls: { begin }, about: () => ({ fast: false }) });

it('has models once the first ones are loaded, or at once when they were saved before', async () => {
  const path = await fileIn();
  const given = givenAt(path);
  const steps: string[] = [];

  void given.had.then(() => steps.push('had'));
  await given.keep({ providers: [] }, async () => {
    await given.modelOptions.createRuntime();
    steps.push('loaded');
  });
  await given.had;
  expect(steps).toEqual(['loaded', 'had']);
  await givenAt(path).had;
});

it('keeps a stopped answer stopped, though its finished message came in just then', async () => {
  const stop = new AbortController();

  using server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => {
      stop.abort();

      return new Response(new ReadableStream());
    },
  });

  const given = givenAt(await fileIn(), () => ({
    authToken: randomUUID(),
    proxyUrl: server.url.origin,
    message: () => fauxAssistantMessage('All of it.'),
    end: () => {},
  }));

  await given.keep(GIVEN, async () => {});

  const { models } = await createApplicationModels({}, given.modelOptions);
  const model = models.getModel('claude-code', 'claude-opus-5-6');

  if (!model) throw new Error('No model was given.');

  const reply = await models.completeSimple(
    model,
    { messages: [{ role: 'user', content: 'Go', timestamp: 1 }] },
    { signal: stop.signal },
  );

  expect(reply).toMatchObject({ stopReason: 'aborted', content: [] });
});

it.each([
  ['broken', (path: string) => Bun.write(path, '{')],
  ['linked', (path: string) => symlink('/nowhere', path)],
])(
  'has only the given models, whatever is in the VM’s own Pi folder: %s files',
  async (_, make) => {
    const path = await fileIn();
    const given = givenAt(path);
    const before = process.env.PI_CODING_AGENT_DIR;

    process.env.PI_CODING_AGENT_DIR = dirname(path);

    try {
      await Promise.all(
        ['auth.json', 'models.json', 'settings.json'].map((name) =>
          make(join(dirname(path), name)),
        ),
      );
      await given.keep(GIVEN, async () => {});

      const { models, configurationError, globalDefaults } = await createApplicationModels(
        { provider: 'claude-code', model: 'claude-opus-5-6' },
        given.modelOptions,
      );

      expect(configurationError).toBeUndefined();
      expect(globalDefaults).toEqual({});
      expect(models.getProviders().map(({ id }) => id)).toEqual(['claude-code']);
      expect(await models.getAvailable()).toHaveLength(1);
      expect(models.isUsingSubscription?.('claude-code')).toBe(true);
    } finally {
      if (before === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = before;
    }
  },
);

it('takes in one list at a time, so the newest one stays', async () => {
  const given = givenAt(await fileIn());
  const steps: string[] = [];

  const keep = (name: string, list: typeof GIVEN) =>
    given.keep(list, async () => {
      steps.push(`${name} loads`);
      // oxlint-disable-next-line visor/test-sleeps -- time for the second list to overtake the first
      await Bun.sleep(5);
      steps.push(`${name} loaded`);
    });

  await Promise.all([keep('first', GIVEN), keep('second', { providers: [] })]);

  const { models } = await createApplicationModels({}, given.modelOptions);

  expect(steps).toEqual(['first loads', 'first loaded', 'second loads', 'second loaded']);
  expect(models.getProviders()).toEqual([]);
});
