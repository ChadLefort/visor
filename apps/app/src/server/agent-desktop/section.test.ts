import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { ItemDoc, ParentDoc } from '~/server/workflow/documents';

import { createAgentDesktopExtension } from './section';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true });
});

const toolsDirectory = async (files: string[]) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-agent-desktop-'));

  directories.push(directory);

  for (const file of files) await writeFile(join(directory, file), '');

  return directory;
};

const told = (
  bundledTools: string | undefined,
  item: object,
  { conversationId = 1, tools = ['bash'] } = {},
) => {
  const read = {
    snapshot: async (doc: unknown, id: number) => {
      if (doc === ParentDoc && id === 2) return { owner: 1 };

      return doc === ItemDoc && id === 1 ? { item } : undefined;
    },
  };

  const input = { conversationId, read, agent: { tools: tools.map((name) => ({ name })) } };

  return createAgentDesktopExtension(bundledTools).sections?.[0]?.render(
    input as unknown as PromptInput,
    BACKGROUND_CONTEXT,
  );
};

const CHAT = { kind: 'chat' };

test.each([
  ['a general chat', CHAT, true],
  ['a project chat', { kind: 'chat', sourceRepo: '/repo' }, true],
  ['a guarded chat', { kind: 'chat', guarded: true }, false],
  ['a sandboxed chat', { kind: 'chat', sandboxed: true }, false],
  ['a ticket or coding task', { kind: 'coding' }, false],
  ['a general task', { kind: 'general' }, false],
])(
  'tells %s and its subagents about agent-desktop only if they may run it',
  async (_, item, may) => {
    const bundled = await toolsDirectory(['agent-desktop']);

    for (const conversationId of [1, 2]) {
      const text = await told(bundled, item, { conversationId });

      if (may) expect(text).toContain('agent-desktop skills get desktop');
      else expect(text).toBeUndefined();
    }
  },
);

test('says nothing where Visor bundles no agent-desktop, or the agent has no bash', async () => {
  expect(await told(undefined, CHAT)).toBeUndefined();
  expect(await told(await toolsDirectory(['visor']), CHAT)).toBeUndefined();
  expect(
    await told(await toolsDirectory(['agent-desktop']), CHAT, { tools: ['read'] }),
  ).toBeUndefined();
});
