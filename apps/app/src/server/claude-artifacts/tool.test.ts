import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';

import { createConfinement } from '~/server/files/confinement';
import { durableId } from '~/server/runtime/durable-ids';
import { ItemDoc, ParentDoc } from '~/server/workflow/documents';

import type { PublishClaudeArtifactInput } from './cli';
import { readClaudeArtifacts, recordClaudeArtifact } from './documents';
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
    confinement: createConfinement('/memory'),
    signedIn: async () => true,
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

test('reports when an update request publishes a new artifact id instead of updating in place', async () => {
  const extension = createClaudeArtifactExtension({
    confinement: createConfinement('/memory'),
    signedIn: async () => true,
    publish: async ({ title }) => ({
      id: 'xyz',
      title,
      url: 'https://claude.ai/artifact/xyz',
    }),
  });

  const tool = extension.tools?.find((candidate) => candidate.name === 'claude_artifact');
  const harness = await openHarness();

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);

    await conversation.commit(async (tx) => {
      await recordClaudeArtifact(tx, conversation.id, {
        id: 'abc',
        title: 'Original',
        url: 'https://claude.ai/artifact/abc',
      });
    }, BACKGROUND_CONTEXT);

    const api = {
      conversationId: conversation.id,
      snapshot: async () => undefined,
      commit: conversation.commit.bind(conversation),
    } as never;

    const result = await tool?.execute(
      { title: 'Revised', instructions: 'Update heading', artifactId: 'abc' },
      api,
      BACKGROUND_CONTEXT,
    );

    const text = result?.output?.[0]?.type === 'text' ? result.output[0].text : '';

    expect(text).toContain(
      'Published a new Claude artifact "Revised" at https://claude.ai/artifact/xyz instead of updating "abc" in place.',
    );
    expect(text).not.toContain('Updated Claude artifact');

    const stored = await conversation.commit(
      (tx) => readClaudeArtifacts(tx, conversation.id),
      BACKGROUND_CONTEXT,
    );

    expect(stored).toEqual([
      { id: 'xyz', title: 'Revised', url: 'https://claude.ai/artifact/xyz' },
      { id: 'abc', title: 'Original', url: 'https://claude.ai/artifact/abc' },
    ]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

test('refuses sandboxed chats and their subagents, and requires source or instructions otherwise', async () => {
  let published = 0;

  const extension = createClaudeArtifactExtension({
    confinement: createConfinement('/memory'),
    signedIn: async () => true,
    publish: async ({ title }) => {
      published += 1;

      return { id: 'ok1', title, url: 'https://claude.ai/artifact/ok1' };
    },
  });

  const tool = extension.tools?.find((candidate) => candidate.name === 'claude_artifact');
  const ownerId = durableId<ConversationId>(10);
  const childId = durableId<ConversationId>(11);

  const apiFor = (conversationId: ConversationId, sandboxed: boolean) =>
    ({
      conversationId,
      snapshot: async (doc: unknown, docId: ConversationId) => {
        if (doc === ParentDoc && docId === childId) return { owner: ownerId };

        if (doc === ItemDoc && docId === ownerId) return { item: { sandboxed } };

        return undefined;
      },
      commit: async () => {},
    }) as never;

  await expect(
    tool?.execute({ title: 'Empty' }, apiFor(ownerId, false), BACKGROUND_CONTEXT),
  ).rejects.toThrow('Pass content, path, or instructions');
  await expect(
    tool?.execute(
      { title: 'Direct', content: '<p>hi</p>' },
      apiFor(ownerId, true),
      BACKGROUND_CONTEXT,
    ),
  ).rejects.toThrow("A sandboxed chat can't publish claude.ai artifacts");
  await expect(
    tool?.execute(
      { title: 'From subagent', instructions: 'Build a page' },
      apiFor(childId, true),
      BACKGROUND_CONTEXT,
    ),
  ).rejects.toThrow("A sandboxed chat can't publish claude.ai artifacts");
  expect(published).toBe(0);
});

test('shows the prompt hint only for unsandboxed Claude providers when enabled and signed in', async () => {
  const ownerId = durableId<ConversationId>(20);
  const childId = durableId<ConversationId>(21);
  let signInChecks = 0;

  const render = (
    provider: string | undefined,
    signedIn: boolean,
    enabled: boolean,
    { sandboxed = false, subagent = false }: { sandboxed?: boolean; subagent?: boolean } = {},
  ) => {
    const extension = createClaudeArtifactExtension({
      confinement: createConfinement('/memory'),
      publish: () => Promise.reject(new Error('Rendering the hint never publishes.')),
      signedIn: () => {
        signInChecks += 1;

        return Promise.resolve(signedIn);
      },
    });

    const deferred = enabled ? (extension.tools ?? []) : [];

    return extension.sections?.[0]?.render(
      {
        conversationId: subagent ? childId : ownerId,
        read: {
          snapshot: async (doc: unknown, docId: ConversationId) => {
            if (doc === ParentDoc && docId === childId) return { owner: ownerId };

            if (doc === ItemDoc && docId === ownerId) return { item: { sandboxed } };

            return undefined;
          },
        },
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

  const checksBeforeSandboxed = signInChecks;

  expect(await render('claude-code', true, true, { sandboxed: true })).toBeUndefined();
  expect(
    await render('claude-code', true, true, { sandboxed: true, subagent: true }),
  ).toBeUndefined();
  expect(signInChecks).toBe(checksBeforeSandboxed);
});
