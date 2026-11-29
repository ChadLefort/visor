import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, DocumentReader } from '@earendil-works/pi-durable';

import { ItemDoc, ParentDoc } from '~/server/workflow/documents';

import { isPersonalConversation, requirePersonal } from './capabilities';

const conversations = [
  ['general chat', { kind: 'chat' }, true],
  ['project chat', { kind: 'chat', sourceRepo: '/repo' }, false],
  ['coding task', { kind: 'coding' }, false],
  ['general task', { kind: 'general' }, false],
  ['cron in project', { kind: 'chat', repository: '/repo' }, false],
  ['chat in worktree', { kind: 'chat', workspace: '/work' }, false],
] as const;

const reader = (item: unknown) =>
  ({
    snapshot: async (doc: unknown, id: ConversationId) => {
      if (doc === ParentDoc && id === 2) return { owner: 1 };

      if (doc === ItemDoc && id === 1) return { item };

      return undefined;
    },
  }) as unknown as DocumentReader;

test.each(conversations)(
  'pins personal gating for %s and its subagent',
  async (_name, item, personal) => {
    const read = reader(item);

    expect(await isPersonalConversation(read, 1 as ConversationId, BACKGROUND_CONTEXT)).toBe(
      personal,
    );
    expect(await isPersonalConversation(read, 2 as ConversationId, BACKGROUND_CONTEXT)).toBe(
      personal,
    );

    for (const id of [1, 2]) {
      const check = requirePersonal(
        read,
        id as ConversationId,
        'Fixture tools',
        BACKGROUND_CONTEXT,
      );

      if (personal) await expect(check).resolves.toBeUndefined();
      else {
        await expect(check).rejects.toThrow('Fixture tools only work in chats without a project.');
      }
    }
  },
);

test('a missing owning item cannot use personal tools', async () => {
  await expect(
    requirePersonal(reader(undefined), 2 as ConversationId, 'Fixture tools', BACKGROUND_CONTEXT),
  ).rejects.toThrow('Fixture tools only work in chats without a project.');
});
