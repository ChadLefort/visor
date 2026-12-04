import { expect, test } from 'bun:test';

import type { Context, Model, Models } from '@earendil-works/pi-ai';

import {
  createClaudeArtifactLogin,
  gateClaudeArtifactTool,
  isClaudeArtifactProvider,
} from './availability';

const declaredTools = ({ messages }: Context) =>
  messages.flatMap((message) =>
    message.role === 'system' ? (message.toolsAdded ?? []).map(({ name }) => name) : [],
  );

const tool = (name: string) => ({ name, description: name, parameters: {} });

test('allows claude_artifact only on claude-code and anthropic providers', () => {
  expect(isClaudeArtifactProvider('claude-code')).toBe(true);
  expect(isClaudeArtifactProvider('anthropic')).toBe(true);
  expect(isClaudeArtifactProvider('openai')).toBe(false);
  expect(isClaudeArtifactProvider('antigravity')).toBe(false);
  expect(isClaudeArtifactProvider(undefined)).toBe(false);
});

test('caches Claude Code login state, deduplicates concurrent checks, and treats failures as signed out', async () => {
  let clock = 1000;
  let calls = 0;
  let next: () => Promise<{ available: boolean; loggedIn: boolean }> = () =>
    Promise.resolve({ available: true, loggedIn: true });

  const check = createClaudeArtifactLogin(
    () => {
      calls += 1;

      return next();
    },
    { ready: 5000, missing: 1000 },
    () => clock,
  );

  expect(await Promise.all([check(), check()])).toEqual([true, true]);
  expect(calls).toBe(1);

  clock += 4999;
  expect(await check()).toBe(true);
  expect(calls).toBe(1);

  clock += 1;
  next = () => Promise.reject(new Error('spawn failed'));
  expect(await check()).toBe(false);
  expect(calls).toBe(2);

  clock += 999;
  expect(await check()).toBe(false);
  expect(calls).toBe(2);

  clock += 1;
  next = () => Promise.resolve({ available: true, loggedIn: false });
  expect(await check()).toBe(false);
  expect(calls).toBe(3);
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
