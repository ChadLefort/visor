import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput, ToolExecutionApi } from '@earendil-works/pi-durable';

import { ItemDoc, ParentDoc } from '@/server/workflow/documents';

import { createMemoryExtension } from './extension';
import type { MemoryStore } from './files';

test('a sandboxed chat reads its memory and cannot change it', async () => {
  const saved: string[] = [];

  const files: MemoryStore = {
    folder: '/fixture/memory',
    name: (file) => `${file}.md`,
    readAll: async () => ({ soul: '', user: '', memory: '' }),
    read: async () => 'Fixture memory',
    update: async (_file, change) => {
      const next = await change('');

      saved.push(next);

      return next;
    },
  };

  const extension = createMemoryExtension(files, async () => []);
  const tool = extension.tools?.find(({ name }) => name === 'memory');

  if (!tool) throw new Error('Missing memory.');

  const api = (sandboxed: boolean) =>
    ({
      conversationId: 1,
      snapshot: async (doc: unknown) =>
        doc === ItemDoc
          ? { item: { kind: 'chat', ...(sandboxed ? { sandboxed } : {}) } }
          : undefined,
    }) as unknown as ToolExecutionApi;

  const add = { action: 'add', file: 'memory', entry: 'Likes tea.' };

  await expect(tool.execute(add, api(true), BACKGROUND_CONTEXT)).rejects.toThrow(
    'can read memory, not change it',
  );
  expect(saved).toEqual([]);

  const input = { conversationId: 1, read: api(true) } as unknown as PromptInput;

  expect(await extension.sections?.at(-1)?.render(input, BACKGROUND_CONTEXT)).toContain(
    'Fixture memory',
  );

  await tool.execute(add, api(false), BACKGROUND_CONTEXT);
  expect(saved).toEqual(['Likes tea.']);
});

test('personal prompts and tool execution agree for primary agents and subagents', async () => {
  const files: MemoryStore = {
    folder: '/fixture/memory',
    name: (file) => `${file}.md`,
    readAll: async () => ({ soul: '', user: '', memory: '' }),
    read: async () => 'Fixture memory',
    update: async (_file, change) => change(''),
  };

  const extension = createMemoryExtension(files, async () => []);
  const tool = extension.tools?.find((tool) => tool.name === 'search_chats');

  if (!tool) throw new Error('Missing search_chats.');

  for (const personal of [true, false]) {
    for (const conversationId of [1, 2]) {
      const api = {
        conversationId,
        snapshot: async (doc: unknown, id: number) => {
          if (doc === ParentDoc && id === 2) return { owner: 1 };

          if (doc === ItemDoc && id === 1)
            return { item: { kind: 'chat', ...(personal ? {} : { sourceRepo: '/repo' }) } };

          return undefined;
        },
      } as unknown as ToolExecutionApi;

      const input = { conversationId: api.conversationId, read: api } as unknown as PromptInput;

      for (const section of extension.sections ?? [])
        expect(Boolean(await section.render(input, BACKGROUND_CONTEXT))).toBe(personal);

      const result = tool.execute({ query: 'fixture' }, api, BACKGROUND_CONTEXT);

      if (personal)
        await expect(result).resolves.toMatchObject({
          output: [{ type: 'text', text: 'No earlier chat mentions that.' }],
        });
      else await expect(result).rejects.toThrow('only work in chats without a project');
    }
  }
});
