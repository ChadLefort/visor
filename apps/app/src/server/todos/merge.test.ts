import { expect, it } from 'bun:test';

import type { Todo } from '@visor/shared/todo-list';

import type { StoredTodo } from './documents';
import { mergeSynced } from './merge';

const owner = { id: 'owner', name: 'Owner', username: 'owner' };
const TASK = 'task-12345678-1234-4234-8234-123456789abc';

const copy: Todo = {
  id: 'todo-12345678-1234-4234-8234-123456789abc',
  revision: 1,
  title: 'Tidy the site',
  notes: 'Start with the footer.',
  createdAt: '2099-01-01T00:00:00.000Z',
  updatedAt: '2099-01-02T00:00:00.000Z',
};

const stored = (fields: Partial<StoredTodo> = {}): StoredTodo => ({ ...copy, owner, ...fields });
const none = { going: new Set<string>() };

it("keeps the owner's marker while the words are the same, and drops it when they change", () => {
  const mine = stored({ ownerWrote: true });
  const spaced = { ...copy, notes: 'Start  with the\nfooter. ' };

  expect(mergeSynced(spaced, mine, none)).toMatchObject({ ownerWrote: true });
  expect(mergeSynced({ ...copy, notes: 'Start with the header.' }, mine, none)).not.toHaveProperty(
    'ownerWrote',
  );
  // A copy never brings the marker itself.
  expect(mergeSynced({ ...copy, ownerWrote: true }, stored(), none)).not.toHaveProperty(
    'ownerWrote',
  );
});

it('keeps a Board task here when a copy comes without it, stamped just after that copy', () => {
  const merged = mergeSynced(copy, stored({ workflow: TASK }), { workflow: TASK, ...none });

  expect(merged).toMatchObject({ workflow: TASK, updatedAt: '2099-01-02T00:00:00.001Z' });
  // A copy that changes nothing here keeps its own stamp.
  expect(mergeSynced(copy, stored(), none).updatedAt).toBe(copy.updatedAt);
});

const start = (key: string, at: string, on?: string) => ({ key, at, ...(on ? { on } : {}) });

it('keeps two starts, the later one first, ties going by key, and a going one over a finished one', () => {
  const here = start('chat-b', '2099-01-01T00:00:00.000Z');
  const there = start('chat-a', '2099-01-01T00:00:00.000Z', 'https://cake.example');
  const work = { started: here, going: new Set<string>() };
  const tied = mergeSynced({ ...copy, started: there }, stored({ started: here }), work);

  // Same moment: the larger key wins, on every instance alike.
  expect(tied).toMatchObject({ started: here, otherStarts: [there] });
  expect(tied.conversationKeys).toEqual(['chat-b', 'chat-a']);

  const later = start('chat-c', '2099-01-01T00:00:01.000Z');
  const finished = start('chat-a', '2099-01-01T00:00:02.000Z');

  // Both here: the one still going wins, however late the other was made.
  expect(
    mergeSynced({ ...copy, started: finished }, stored({ started: later }), {
      started: later,
      going: new Set(['chat-c']),
    }),
  ).toMatchObject({ started: later, otherStarts: [finished] });
});
