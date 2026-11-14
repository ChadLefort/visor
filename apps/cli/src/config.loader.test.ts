import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConfigError } from '@visor/cli-shared/cli/config';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';

import { defaultConfig, loadConfig } from '~/config';

const originalEnv = { ...process.env };

let tempDir: string;

const file = (name: string) => join(tempDir, 'visor', 'personal', name);

beforeAll(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'visor-config-test-'));
  process.env['XDG_CONFIG_HOME'] = tempDir;
});

beforeEach(async () => {
  await rm(join(tempDir, 'visor', 'personal'), { recursive: true, force: true });
  mkdirSync(join(tempDir, 'visor', 'personal'), { recursive: true });
});

afterAll(async () => {
  restoreEnv(originalEnv);
  await rm(tempDir, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('uses the defaults without writing a file when there is none', () => {
    expect(loadConfig()).toEqual(defaultConfig);
    expect(existsSync(file('config.json'))).toBe(false);
  });

  it('loads a valid config file', () => {
    writeFileSync(
      file('config.json'),
      JSON.stringify({
        environments: ['prod'],
        process_matchers: ['node'],
        ai_usage: { openai: false, copilot_credits: { org: 'fixture-org', limit: 100 } },
      }),
    );

    const config = loadConfig();

    expect(config.environments).toEqual(['prod']);
    expect(config.process_matchers).toEqual(['node']);
    expect(config.ai_usage.openai).toBe(false);
    expect(config.ai_usage.copilot_credits).toEqual({ org: 'fixture-org', limit: 100 });
  });

  it('fills missing items and fields from the defaults', () => {
    writeFileSync(file('config.json'), JSON.stringify({ ai_usage: { copilot: false } }));

    const config = loadConfig();

    expect(config.environments).toEqual(defaultConfig.environments);
    expect(config.process_matchers).toEqual(defaultConfig.process_matchers);
    expect(config.ai_usage).toEqual({ ...AI_USAGE_DEFAULTS, copilot: false });
  });

  it('stops with the path and the reason for a broken file', () => {
    writeFileSync(file('config.json'), '{invalid json!!!');
    expect(() => loadConfig()).toThrow(ConfigError);

    writeFileSync(file('config.json'), JSON.stringify({ environments: 'qa' }));
    expect(() => loadConfig()).toThrow(new RegExp(`${file('config.json')} is invalid`));
  });

  it('refuses a process matcher that is not a valid regex', () => {
    writeFileSync(file('config.json'), JSON.stringify({ process_matchers: ['[invalid'] }));
    expect(() => loadConfig()).toThrow(ConfigError);
  });
});
