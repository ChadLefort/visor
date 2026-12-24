import { afterEach, expect, setSystemTime, test } from 'bun:test';

import type { Context, Model, Models } from '@earendil-works/pi-ai';
import { PROVIDER_ID as CLAUDE_CODE_PROVIDER_ID } from '@earendil-works/pi-claude-code/src/model-catalog.ts';
import { eventually } from '@visor/testing/eventually.fixture';

import { installFakeClaude } from '~/server/models/claude-code/claude-code.fixture';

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

const signedOutClaude = async () => {
  const claude = await installFakeClaude();

  cleanup.push(claude.close);
  await claude.signIn(false);

  return claude;
};

test('a sign-in counts at once, and one look serves everyone asking meanwhile', async () => {
  const claude = await signedOutClaude();

  expect(await hasClaudeArtifactLogin()).toBe(false);
  await claude.signIn(true);
  await claude.forget();

  expect(await Promise.all([hasClaudeArtifactLogin(), hasClaudeArtifactLogin()])).toEqual([
    true,
    true,
  ]);
  expect(await hasClaudeArtifactLogin()).toBe(true);
  expect(await claude.count('auth')).toBe(1);
});

test('a login a minute old answers while it is checked again, and a sign-out shows after that', async () => {
  const claude = await signedOutClaude();

  await claude.signIn(true);
  expect(await hasClaudeArtifactLogin()).toBe(true);

  await claude.signIn(false);
  await claude.forget();
  setSystemTime(new Date(Date.now() + 61_000));

  expect(await hasClaudeArtifactLogin()).toBe(true);
  await eventually(async () => !(await hasClaudeArtifactLogin()));
  expect(await claude.count('auth')).toBeGreaterThan(0);
});

test('a Claude Code that cannot say counts as signed out', async () => {
  const claude = await signedOutClaude();

  await claude.answerStatus('');
  expect(await hasClaudeArtifactLogin()).toBe(false);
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
