import { afterEach, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

import { WRITE_CHECK } from '../write-probe.fixture';
import { readPiJson, readSettingsJson } from './global-settings-file';

const runtimeUrl = new URL('../model-runtime.ts', import.meta.url).href;

const reasoningModel = () => {
  const model = anthropicProvider()
    .getModels()
    .find((model) => getSupportedThinkingLevels(model).includes('high'));

  if (!model) throw new Error('Missing SDK reasoning fixture model');

  return model;
};

const stowProbe = (modelId: string, key: string, marker: string, perModel: boolean) => `
  import assert from 'node:assert/strict';
  import { existsSync } from 'node:fs';
  import { createApplicationModels } from ${JSON.stringify(runtimeUrl)};
  let network = 0;
  ${WRITE_CHECK}
  globalThis.fetch = async () => { network++; throw new Error('Unexpected network'); };
  const app = await createApplicationModels({});
  assert.equal(app.configurationError,undefined);
  assert.equal(app.globalDefaults.defaultProvider,'anthropic');
  assert.equal(app.globalDefaults.defaultModel,${JSON.stringify(modelId)});
  assert.equal(app.globalDefaults.defaultThinkingLevel,'low');
  assert.deepEqual(app.globalDefaults.modelThinkingLevels,${JSON.stringify(perModel ? { [key]: 'high' } : {})});
  assert.ok(app.models.getModel('anthropic',${JSON.stringify(modelId)}));
  assert.ok((await app.models.getAvailable('anthropic')).some(model=>model.id===${JSON.stringify(modelId)}));
  assert.deepEqual(app.globalDefaults.enabledModels,[${JSON.stringify(key)}]);
  assert.equal(existsSync(${JSON.stringify(marker)}),false);
  assert.deepEqual(settled(),[]);
  assert.equal(network,0);
  console.log(JSON.stringify({writes:settled().length,network,helpers:0}));
`;

afterEach(removeChildHomes);

const runProbe = (home: string, source: string) =>
  runBun(['--eval', source], { HOME: home, PATH: '/usr/bin:/bin', TZ: 'UTC', PI_OFFLINE: '1' });

it('inherits Stow-linked non-secret settings and enabled models with the real SDK and zero effects', async () => {
  const home = await childHome('visor-stow-settings-');
  const agentDir = join(home, '.pi/agent');
  const stowDir = join(home, 'dotfiles/pi/.pi/agent');
  const target = join(stowDir, 'settings.json');
  const settings = join(agentDir, 'settings.json');
  const marker = join(home, 'helper-called');

  const model = reasoningModel();
  const key = `anthropic/${model.id}`;

  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(stowDir, { recursive: true });
  fs.symlinkSync('../../dotfiles/pi/.pi/agent/settings.json', settings);

  const auth = JSON.stringify({
    anthropic: { type: 'api_key', key: `!printf unexpected > '${marker}'; printf fixture-key` },
  });

  fs.writeFileSync(join(agentDir, 'auth.json'), auth, { mode: 0o400 });

  for (const perModel of [true, false]) {
    const content = JSON.stringify({
      defaultProvider: 'anthropic',
      defaultModel: model.id,
      defaultThinkingLevel: 'low',
      ...(perModel ? { modelThinkingLevels: { [key]: 'high' } } : {}),
      enabledModels: [key],
    });

    fs.writeFileSync(target, content);

    const result = await runProbe(home, stowProbe(model.id, key, marker, perModel));

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({ writes: 0, network: 0, helpers: 0 });
    expect(fs.readFileSync(target, 'utf8')).toBe(content);
    expect(fs.readFileSync(join(agentDir, 'auth.json'), 'utf8')).toBe(auth);
    expect(fs.lstatSync(settings).isSymbolicLink()).toBe(true);
  }
});

it('rejects unsafe non-secret targets without relaxing credential/cache no-follow reads', () => {
  const home = fs.mkdtempSync(join(tmpdir(), 'visor-settings-policy-'));
  const settings = join(home, 'settings.json');
  const target = join(home, 'target.json');

  try {
    expect(readSettingsJson(settings)).toBeUndefined();
    fs.symlinkSync(target, settings);
    expect(readSettingsJson(settings)).toBeUndefined();
    fs.writeFileSync(target, '{}');
    expect(readSettingsJson(settings)).toEqual({});
    expect(readPiJson(settings)).toEqual({});
    fs.symlinkSync(target, join(home, 'auth.json'));
    expect(() => readPiJson(join(home, 'auth.json'))).toThrow('unavailable');
    fs.writeFileSync(target, ' '.repeat(262_145));
    expect(() => readSettingsJson(settings)).toThrow('unavailable');
    fs.writeFileSync(target, '{');
    expect(() => readSettingsJson(settings)).toThrow('unavailable');
    fs.rmSync(target);
    fs.mkdirSync(target);
    expect(() => readSettingsJson(settings)).toThrow('unavailable');
    fs.rmSync(target, { recursive: true });

    const fifo = spawnSync('mkfifo', [target], {
      env: { PATH: '/usr/bin:/bin' },
      encoding: 'utf8',
    });

    expect(fifo.status).toBe(0);
    expect(() => readSettingsJson(settings)).toThrow('unavailable');
    fs.rmSync(target);
    fs.symlinkSync('/dev/null', target);
    expect(() => readSettingsJson(settings)).toThrow('unavailable');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
