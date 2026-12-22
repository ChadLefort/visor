import { afterEach, expect, it } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

import { createDiscoveryCredentials, createDiscoveryModelsStore } from './discovery-storage';
import { readPiJson } from './settings/global-settings-file';
import { WRITE_CHECK } from './write-probe.fixture';

const runtimeUrl = new URL('./model-runtime.ts', import.meta.url).href;
const discoveryUrl = new URL('./discovery-runtime.ts', import.meta.url).href;

afterEach(removeChildHomes);

const child = (home: string, source: string) =>
  runBun(['--eval', source], { HOME: home, PATH: '/usr/bin:/bin', TZ: 'UTC', PI_OFFLINE: '1' });

const catalogProbe = (cached: boolean) => `
  import assert from 'node:assert/strict';
  import { createApplicationModels } from ${JSON.stringify(runtimeUrl)};
  let network = 0;
  ${WRITE_CHECK}
  globalThis.fetch = async () => { network++; throw new Error('Unexpected network'); };
  const app = await createApplicationModels({provider:'anthropic',model:'unknown-fixture'});
  const models = app.models;
  assert.ok(models.getModels('anthropic').length > 1);
  assert.equal(models.getModel('anthropic','cached-fixture')?.contextWindow, ${cached ? 1234 : undefined});
  await models.refresh({allowNetwork:true});
  await models.getAvailable();
  await models.getAllAvailable();
  await models.checkAuth('anthropic');
  await assert.rejects(models.getAuth('anthropic'));
  await assert.rejects(models.login('anthropic','api_key',{}));
  await assert.rejects(models.logout('anthropic'));
  assert.equal(network,0);
  assert.deepEqual(settled(),[]);
  console.log(JSON.stringify({available:(await models.getAvailable('anthropic')).length,network,writes:settled().length}));
`;

const cachedModelsStore = () =>
  JSON.stringify({
    anthropic: {
      models: [
        {
          id: 'cached-fixture',
          name: 'Cached fixture',
          provider: 'anthropic',
          api: 'anthropic-messages',
          baseUrl: 'https://unused.invalid',
          input: ['text'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          reasoning: false,
          contextWindow: 1234,
          maxTokens: 100,
        },
      ],
      lastModified: Date.now() + 1e11,
    },
  });

it('uses the real SDK catalog with zero helper, network, or Pi-file effects, including a missing auth parent', async () => {
  const home = await childHome('visor-discovery-');
  const agentDir = join(home, '.pi/agent');
  const marker = join(home, 'helper-called');

  const missing = await child(home, catalogProbe(false));

  expect(missing.status).toBe(0);
  expect(missing.stderr).toBe('');
  expect(JSON.parse(missing.stdout)).toEqual({ available: 0, network: 0, writes: 0 });
  expect(existsSync(join(home, '.pi'))).toBe(false);
  mkdirSync(agentDir, { recursive: true });

  const auth = JSON.stringify({
    anthropic: { type: 'api_key', key: `!printf called > '${marker}'; printf fixture-key` },
  });

  writeFileSync(join(agentDir, 'auth.json'), auth, { mode: 0o400 });
  writeFileSync(join(agentDir, 'settings.json'), '{}', { mode: 0o400 });

  const cache = cachedModelsStore();

  writeFileSync(join(agentDir, 'models-store.json'), cache, { mode: 0o400 });

  const configured = await child(home, catalogProbe(true));

  expect(configured.status).toBe(0);
  expect(configured.stderr).toBe('');
  expect(JSON.parse(configured.stdout).available).toBeGreaterThan(1);
  expect(existsSync(marker)).toBe(false);
  expect(readFileSync(join(agentDir, 'auth.json'), 'utf8')).toBe(auth);
  expect(readFileSync(join(agentDir, 'models-store.json'), 'utf8')).toBe(cache);
  expect(existsSync(join(agentDir, 'auth.json.lock'))).toBe(false);
  expect(existsSync(join(agentDir, 'settings.json.lock'))).toBe(false);
});

const standIn = (id: string) => ({
  id,
  name: `${id} (Claude Code)`,
  provider: 'claude-code',
  api: 'claude-code-stream-json',
  baseUrl: 'process://claude-code',
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  reasoning: true,
  contextWindow: 200_000,
  maxTokens: 64_000,
});

it('knows a plan sign-in from an API key', async () => {
  const home = await childHome('visor-discovery-plan-');
  const agentDir = join(home, '.pi/agent');

  mkdirSync(agentDir, { recursive: true });
  writeFileSync(
    join(agentDir, 'auth.json'),
    JSON.stringify({
      anthropic: { type: 'oauth', access: 'a', refresh: 'r', expires: Date.now() + 1e9 },
      xai: { type: 'api_key', key: 'fixture-key' },
    }),
    { mode: 0o600 },
  );

  const probe = await child(
    home,
    `import { createApplicationModels } from ${JSON.stringify(runtimeUrl)};
    const { models } = await createApplicationModels({});
    console.log(JSON.stringify(['anthropic', 'xai'].map((id) => models.isUsingSubscription(id))));`,
  );

  expect(JSON.parse(probe.stdout)).toEqual([true, false]);
});

it('gives a Claude Code model saved with made-up numbers the size and price Pi knows', async () => {
  const agentDir = mkdtempSync(join(tmpdir(), 'visor-models-store-'));

  try {
    writeFileSync(
      join(agentDir, 'models-store.json'),
      JSON.stringify({
        'claude-code': { models: [standIn('claude-opus-5-6'), standIn('claude-unheard-of')] },
      }),
      { mode: 0o600 },
    );

    const saved = await createDiscoveryModelsStore(agentDir).read('claude-code');

    expect(saved?.models).toMatchObject([
      {
        id: 'claude-opus-5-6',
        provider: 'claude-code',
        baseUrl: 'process://claude-code',
        contextWindow: 1_000_000,
      },
      { id: 'claude-unheard-of', contextWindow: 200_000 },
    ]);
    expect(saved?.models[0]?.cost.input).toBeGreaterThan(0);
  } finally {
    rmSync(agentDir, { recursive: true, force: true });
  }
});

it("keeps a Claude Code model's real size after its first request loads Pi's own runtime", async () => {
  const home = await childHome('visor-sizes-');
  const agentDir = join(home, '.pi/agent');

  mkdirSync(agentDir, { recursive: true });
  writeFileSync(
    join(agentDir, 'models-store.json'),
    JSON.stringify({ 'claude-code': { models: [standIn('claude-opus-5-6')] } }),
    { mode: 0o600 },
  );

  const result = await child(
    home,
    `
    import { createProvider } from '@earendil-works/pi-ai';
    import { fauxProvider, fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
    import { createDiscoveryRuntime } from ${JSON.stringify(discoveryUrl)};
    const models = await createDiscoveryRuntime();
    const api = 'claude-code-stream-json';
    const faux = fauxProvider({provider:'claude-code',api,models:[{id:'claude-opus-5-6'}],tokensPerSecond:Infinity});
    faux.setResponses([fauxAssistantMessage('fixture reply')]);
    const { stream, streamSimple } = faux.provider;
    models.registerNativeProvider(createProvider({
      id:'claude-code',
      auth:{apiKey:{name:'Fixture',resolve:async() => ({auth:{apiKey:'fixture'}})}},
      models:[],
      fetchModels:async() => [],
      api:{stream,streamSimple},
    }));
    await models.refresh();
    const model = () => models.getModel('claude-code','claude-opus-5-6');
    const before = model()?.contextWindow;
    const reply = await models.completeSimple(model(),{messages:[{role:'user',content:'hi',timestamp:0}]});
    await new Promise((resolve) => setImmediate(resolve));
    console.log(JSON.stringify({before,after:model()?.contextWindow,stop:reply.stopReason}));
  `,
  );

  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({ before: 1_000_000, after: 1_000_000, stop: 'stop' });
});

it('defers writable and helper-resolving SDK auth until a real scripted model request', async () => {
  const home = await childHome('visor-execution-');
  const agentDir = join(home, '.pi/agent');
  const marker = join(home, 'helper-called');

  mkdirSync(agentDir, { recursive: true });
  writeFileSync(
    join(agentDir, 'auth.json'),
    JSON.stringify({
      fixture: { type: 'api_key', key: `!printf called > '${marker}'; printf fixture-key` },
    }),
  );

  const result = await child(
    home,
    `
    import assert from 'node:assert/strict';
    import { existsSync } from 'node:fs';
    import { fauxProvider, fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
    import { createDiscoveryRuntime } from ${JSON.stringify(discoveryUrl)};
    const models = await createDiscoveryRuntime();
    const faux = fauxProvider({provider:'fixture',models:[{id:'fixture'}],tokensPerSecond:Infinity});
    faux.setResponses([fauxAssistantMessage('fixture reply')]);
    models.registerNativeProvider({...faux.provider,auth:{apiKey:{name:'Fixture',resolve:async({credential}) => ({auth:{apiKey:credential?.key}})}}});
    assert.equal((await models.getAvailable('fixture')).length,1);
    assert.equal(existsSync(${JSON.stringify(marker)}),false);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(models.completeSimple(faux.getModel(),{messages:[]},{signal:controller.signal}));
    assert.equal(existsSync(${JSON.stringify(marker)}),false);
    const reply = await models.completeSimple(faux.getModel(),{messages:[{role:'user',content:'fixture',timestamp:1}]});
    assert.equal(reply.stopReason,'stop');
    assert.equal(faux.state.callCount,1);
    assert.equal(existsSync(${JSON.stringify(marker)}),true);
  `,
  );

  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
});

it('bounds discovery sources and rejects symlinks, devices, malformed and unsupported credentials', async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-discovery-files-'));
  const path = join(home, 'auth.json');

  try {
    expect(readPiJson(path)).toBeUndefined();
    writeFileSync(path, ' '.repeat(262_145));
    expect(() => readPiJson(path)).toThrow('unavailable');
    rmSync(path);
    symlinkSync('/dev/null', path);
    expect(() => readPiJson(path)).toThrow('unavailable');
    expect(() => readPiJson('/dev/null')).toThrow('unavailable');
    rmSync(path);
    writeFileSync(path, JSON.stringify({ anthropic: { type: 'api_key', key: 4 } }));
    await expect(createDiscoveryCredentials(home).read('anthropic')).rejects.toThrow('unavailable');
    writeFileSync(
      path,
      JSON.stringify({ anthropic: { type: 'api_key', key: '${MISSING_DISCOVERY_FIXTURE}' } }),
    );
    expect(await createDiscoveryCredentials(home).read('anthropic')).toEqual({
      type: 'api_key',
      key: undefined,
    });

    const store = createDiscoveryCredentials(home);

    await expect(store.modify('anthropic', async () => undefined)).rejects.toThrow('cannot modify');
    await expect(store.delete('anthropic')).rejects.toThrow('cannot modify');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

it('a sign-in after the backend started counts without a restart', async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-discovery-signin-'));
  const auth = join(home, 'auth.json');

  try {
    writeFileSync(auth, JSON.stringify({ first: { type: 'api_key', key: 'one' } }));

    const credentials = createDiscoveryCredentials(home);

    expect((await credentials.list()).map((entry) => entry.providerId)).toEqual(['first']);

    writeFileSync(
      auth,
      JSON.stringify({
        first: { type: 'api_key', key: 'one' },
        second: { type: 'api_key', key: 'two' },
      }),
    );
    utimesSync(auth, new Date(), new Date(Date.now() + 5000));

    expect((await credentials.list()).map((entry) => entry.providerId)).toEqual([
      'first',
      'second',
    ]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
