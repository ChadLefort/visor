import { afterEach, expect, it } from 'bun:test';

import { createModels, createProvider } from '@earendil-works/pi-ai/models';
import type { Provider } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';

import { installFakeClaude } from '~/server/models/claude-code/claude-code.fixture';
import { bundledProviders } from '~/server/models/settings/package-providers';

import { modelsToGive, offeredModel, requireModelForVm } from './offers';

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const stateOf = (providers: readonly Provider[]) => {
  const models = createModels();

  for (const each of providers) models.setProvider(each);

  return { models, whenLoaded: async () => {}, fromPackage: () => false };
};

const withKey = (id: string, resolve: () => Promise<{ auth: { apiKey: string } } | undefined>) => {
  const { provider: faux } = fauxProvider({ provider: id, models: [{ id: `${id}-model` }] });

  return createProvider({
    id,
    name: id,
    models: [...faux.getModels()],
    auth: { apiKey: { name: 'Key', resolve } },
    api: { stream: faux.stream, streamSimple: faux.streamSimple },
  });
};

const unreadable = async () => {
  throw new Error('The password manager is locked.');
};

const idsOf = (given: Awaited<ReturnType<typeof modelsToGive>>) =>
  given?.providers.map(({ id }) => id);

it('gives a provider whose key can’t be read just now, and leaves out one without a key', async () => {
  const signedIn = withKey('openai', async () => ({ auth: { apiKey: 'key' } }));
  const signedOut = withKey('mistral', async () => undefined);
  const locked = withKey('anthropic', unreadable);
  const state = stateOf([signedIn, signedOut, locked]);

  expect(idsOf(await modelsToGive(state))).toEqual(['openai', 'anthropic']);
  expect(await offeredModel(state, { provider: 'anthropic', id: 'anthropic-model' })).toMatchObject(
    { model: { id: 'anthropic-model' } },
  );
});

it('gives nothing new while no login can be read, or Pi’s models didn’t load', async () => {
  expect(await modelsToGive(stateOf([withKey('anthropic', unreadable)]))).toBeUndefined();
  expect(await modelsToGive(stateOf([]))).toBeUndefined();
});

it('gives Claude Code’s models when it can’t say if it’s signed in, and not once it’s signed out', async () => {
  const claude = await installFakeClaude();

  closers.push(claude.close);

  const state = stateOf(await bundledProviders());

  await claude.answerStatus('Something broke.');

  const given = await modelsToGive(state);

  expect(given?.providers).toMatchObject([{ id: 'claude-code', subscription: true }]);
  expect(given?.providers[0]?.models.length).toBeGreaterThan(0);

  await claude.signIn(false);
  expect(idsOf(await modelsToGive(state))).toEqual([]);
});

it('refuses a Pi package’s model, also while Pi’s packages still load', async () => {
  let loaded = false;

  const state = {
    whenLoaded: async () => {
      loaded = true;
    },
    fromPackage: (provider: string) => loaded && provider === 'packaged',
  };

  await expect(
    requireModelForVm(state, { provider: 'packaged', modelId: 'agent' }),
  ).rejects.toThrow('VMs don’t get models from a Pi package');
  await requireModelForVm(state, { provider: 'openai', modelId: 'gpt' });
  await requireModelForVm(state, undefined);
});
