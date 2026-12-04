import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { durableId } from '~/server/runtime/durable-ids';
import { sandboxRules } from '~/server/sandbox/rules';
import { ParentDoc } from '~/server/workflow/documents';

import type { PublishClaudeArtifactInput } from './cli';
import { readClaudeArtifacts } from './documents';
import { createClaudeArtifactExtension } from './tool';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const openHarness = () =>
  Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

test('publishes from path with embedded HTML images, persists to owner conversation, and updates titles in place', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-claude-tool-'));

  directories.push(dir);
  await writeFile(join(dir, 'shot.png'), 'png-bytes');
  await writeFile(join(dir, 'report.html'), '<img src="shot.png">');

  const calls: PublishClaudeArtifactInput[] = [];
  let version = 0;

  const extension = createClaudeArtifactExtension({
    rules: [],
    publish: async (input) => {
      calls.push(input);
      version += 1;

      return {
        id: input.artifactId ?? 'art_1',
        title: input.title,
        url: `https://claude.ai/code/artifact/${input.artifactId ?? 'art_1'}`,
      };
    },
  });

  const tool = extension.tools?.find((candidate) => candidate.name === 'claude_artifact');
  const harness = await openHarness();

  try {
    const parent = await harness.root(BACKGROUND_CONTEXT);
    const childId = durableId<ConversationId>(99);

    const api = {
      conversationId: childId,
      env: new NodeExecutionEnv({ cwd: dir }),
      snapshot: async (doc: unknown, docId: ConversationId) =>
        doc === ParentDoc && docId === childId ? { owner: parent.id } : undefined,
      commit: parent.commit.bind(parent),
    } as never;

    const first = await tool?.execute(
      { title: 'Initial report', path: 'report.html' },
      api,
      BACKGROUND_CONTEXT,
    );

    expect(calls[0]?.kind).toBe('html');
    expect(calls[0]?.content).toContain('data:image/png;base64,');
    expect(first?.output).toEqual([
      {
        type: 'text',
        text: expect.stringContaining(
          'Published Claude artifact "Initial report" at https://claude.ai/code/artifact/art_1.',
        ),
      },
    ]);

    const second = await tool?.execute(
      { title: 'Final report', instructions: 'Polish headings', artifactId: 'art_1' },
      api,
      BACKGROUND_CONTEXT,
    );

    expect(version).toBe(2);
    expect(second?.output).toEqual([
      {
        type: 'text',
        text: expect.stringContaining(
          'Updated Claude artifact "Final report" at https://claude.ai/code/artifact/art_1.',
        ),
      },
    ]);

    const stored = await parent.commit(
      (tx) => readClaudeArtifacts(tx, parent.id),
      BACKGROUND_CONTEXT,
    );

    expect(stored).toEqual([
      { id: 'art_1', title: 'Final report', url: 'https://claude.ai/code/artifact/art_1' },
    ]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

test('blocks hidden app files in sandboxed chats and requires source or instructions', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-claude-sandbox-'));
  const profile = join(home, '.config', 'visor');

  directories.push(home);
  await mkdir(join(profile, 'chats'), { recursive: true });
  await writeFile(join(profile, 'state.sqlite'), 'secret database');
  await symlink(join(profile, 'state.sqlite'), join(home, 'note.md'));

  let published = 0;

  const extension = createClaudeArtifactExtension({
    rules: sandboxRules({ profile, home, platform: process.platform, agentDir: home }),
    publish: async ({ title }) => {
      published += 1;

      return { id: 'ok1', title, url: 'https://claude.ai/artifact/ok1' };
    },
  });

  const tool = extension.tools?.find((candidate) => candidate.name === 'claude_artifact');

  const api = {
    conversationId: 'c1',
    env: new NodeExecutionEnv({ cwd: home }),
    snapshot: async () => ({ item: { sandboxed: true } }),
    commit: async () => {},
  } as never;

  await expect(tool?.execute({ title: 'Empty' }, api, BACKGROUND_CONTEXT)).rejects.toThrow(
    'Pass content, path, or instructions',
  );
  await expect(
    tool?.execute({ title: 'Leak', path: 'note.md' }, api, BACKGROUND_CONTEXT),
  ).rejects.toThrow('private to the app');
  expect(published).toBe(0);
});

test('shows the prompt hint only for Claude providers when enabled and signed in', async () => {
  const render = (provider: string | undefined, signedIn: boolean, enabled: boolean) => {
    const extension = createClaudeArtifactExtension({ rules: [] }, () => Promise.resolve(signedIn));
    const deferred = enabled ? (extension.tools ?? []) : [];

    return extension.sections?.[0]?.render(
      {
        agent: {
          tools: [],
          deferred,
          model: provider ? { provider, modelId: 'm' } : undefined,
        },
      } as never,
      BACKGROUND_CONTEXT,
    );
  };

  expect(await render('claude-code', true, true)).toContain(
    'claude_artifact, loaded with tool_search',
  );
  expect(await render('anthropic', true, true)).toContain(
    'claude_artifact, loaded with tool_search',
  );
  expect(await render('openai', true, true)).toBeUndefined();
  expect(await render(undefined, true, true)).toBeUndefined();
  expect(await render('claude-code', false, true)).toBeUndefined();
  expect(await render('claude-code', true, false)).toBeUndefined();
});
