import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Context, Model, Models } from '@earendil-works/pi-ai';
import { PROVIDER_ID as CLAUDE_CODE_PROVIDER_ID } from '@earendil-works/pi-claude-code/src/model-catalog.ts';

import {
  gateClaudeArtifactTool,
  hasClaudeArtifactLogin,
  isClaudeArtifactProvider,
} from './availability';

const declaredTools = ({ messages }: Context) =>
  messages.flatMap((message) =>
    message.role === 'system' ? (message.toolsAdded ?? []).map(({ name }) => name) : [],
  );

const tool = (name: string) => ({ name, description: name, parameters: {} });

test('allows claude_artifact only on claude-code and anthropic providers', () => {
  expect(isClaudeArtifactProvider(CLAUDE_CODE_PROVIDER_ID)).toBe(true);
  expect(isClaudeArtifactProvider('claude-code')).toBe(true);
  expect(isClaudeArtifactProvider('anthropic')).toBe(true);
  expect(isClaudeArtifactProvider('openai')).toBe(false);
  expect(isClaudeArtifactProvider('antigravity')).toBe(false);
  expect(isClaudeArtifactProvider(undefined)).toBe(false);
});

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanup.splice(0)) await close();
});

const fakeClaude = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-claude-status-'));
  const command = join(directory, 'claude');
  const answer = join(directory, 'answer');
  const runs = join(directory, 'runs');
  const previous = process.env.PI_CLAUDE_CODE_COMMAND;

  await writeFile(runs, '');
  await writeFile(command, `#!/bin/sh\necho run >> '${runs}'\ncat '${answer}'\n`);
  await chmod(command, 0o755);
  process.env.PI_CLAUDE_CODE_COMMAND = command;
  cleanup.push(async () => {
    if (previous === undefined) delete process.env.PI_CLAUDE_CODE_COMMAND;
    else process.env.PI_CLAUDE_CODE_COMMAND = previous;

    await rm(directory, { recursive: true, force: true });
  });

  return {
    answer: (status: string) => writeFile(answer, status),
    runs: async () => (await readFile(runs, 'utf8')).split('\n').filter(Boolean).length,
  };
};

test('caches Claude Code login state, deduplicates concurrent checks, and treats failures as signed out', async () => {
  const claude = await fakeClaude();
  // oxlint-disable-next-line visor/comments -- bun runs every test file in one process, sharing this module
  // Past anything another test file left cached.
  const start = Date.now() + 86_400_000;
  const at = (offset: number) => setSystemTime(new Date(start + offset));

  at(0);
  await claude.answer('{"loggedIn":true}');
  expect(await Promise.all([hasClaudeArtifactLogin(), hasClaudeArtifactLogin()])).toEqual([
    true,
    true,
  ]);
  expect(await claude.runs()).toBe(1);

  at(59_000);
  expect(await hasClaudeArtifactLogin()).toBe(true);
  expect(await claude.runs()).toBe(1);

  at(61_000);
  await claude.answer('');
  expect(await hasClaudeArtifactLogin()).toBe(false);
  expect(await claude.runs()).toBe(2);

  at(70_000);
  expect(await hasClaudeArtifactLogin()).toBe(false);
  expect(await claude.runs()).toBe(2);

  at(72_000);
  await claude.answer('{"loggedIn":false}');
  expect(await hasClaudeArtifactLogin()).toBe(false);
  expect(await claude.runs()).toBe(3);
});

const offered = async (provider: string, signedIn: () => Promise<boolean>, names: string[]) => {
  const seen: (string[] | undefined)[] = [];

  const models = {
    streamSimple: (_model: unknown, request: Context) => {
      seen.push(declaredTools(request));

      return { result: () => Promise.resolve({}), async *[Symbol.asyncIterator]() {} };
    },
  } as unknown as Models;

  const gated = gateClaudeArtifactTool(models, signedIn);

  const request = {
    messages: [{ role: 'system', content: 'Prompt', toolsAdded: names.map(tool), timestamp: 0 }],
  } as unknown as Context;

  await gated
    .streamSimple({ id: 'm', api: 'a', provider } as unknown as Model<never>, request)
    .result()
    .catch(() => {});

  return seen[0];
};

test('drops claude_artifact outside Claude providers without checking login, and requires login on Claude providers', async () => {
  const names = ['read', 'claude_artifact', 'bash'];
  const failIfAsked = () => Promise.reject(new Error('should not check login'));

  expect(await offered('openai', failIfAsked, names)).toEqual(['read', 'bash']);
  expect(await offered('antigravity', failIfAsked, names)).toEqual(['read', 'bash']);
  expect(await offered('claude-code', failIfAsked, ['read'])).toEqual(['read']);

  expect(await offered('claude-code', () => Promise.resolve(true), names)).toEqual(names);
  expect(await offered('anthropic', () => Promise.resolve(true), names)).toEqual(names);
  expect(await offered('claude-code', () => Promise.resolve(false), names)).toEqual([
    'read',
    'bash',
  ]);
  expect(await offered('anthropic', () => Promise.resolve(false), names)).toEqual(['read', 'bash']);
});
