import { afterEach, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';

import { claudeModel } from '~/server/models/claude-model.fixture';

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
    await given.providers();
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

  const models = createModels();

  for (const provider of await given.providers()) models.setProvider(provider);

  const model = models.getModel('claude-code', 'claude-opus-5-6');

  if (!model) throw new Error('No model was given.');

  const reply = await models.completeSimple(
    model,
    { messages: [{ role: 'user', content: 'Go', timestamp: 1 }] },
    { signal: stop.signal },
  );

  expect(reply).toMatchObject({ stopReason: 'aborted', content: [] });
});
