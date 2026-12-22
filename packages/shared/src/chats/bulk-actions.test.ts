import { expect, it } from 'bun:test';

import { dashboard, generalTicket, task } from '../home/dashboard.fixture';
import { bulkOffers, bulkRemoval, pickedItems } from './bulk-actions';
import type { Picked } from './bulk-actions';
import { removeNote } from './removal';
import type { Ticket } from './ticket';

const jira = (key: string, extra: Partial<Ticket> = {}): Ticket => ({
  ...generalTicket,
  key,
  source: 'jira',
  kind: 'coding',
  ...extra,
});

const chat = (key: string): Ticket => ({ ...generalTicket, key, kind: 'chat' });

const picked = (ticket: Ticket, extra: Partial<Picked> = {}): Picked => ({
  ticket,
  pinned: false,
  ...extra,
});

it('finds tickets and chats, their pins and local tasks, and skips rows gone from the dashboard', () => {
  const local = { ...generalTicket, key: task.id };

  const found = pickedItems(
    {
      ...dashboard,
      tickets: [jira('PROJ-1'), local],
      chats: [chat('chat-1')],
      pins: [{ kind: 'item', key: 'chat-1' }],
    },
    ['chat-1', 'gone', 'PROJ-1', task.id],
  );

  expect(found.map((item) => [item.ticket.key, item.pinned, item.task?.id])).toEqual([
    ['chat-1', true, undefined],
    ['PROJ-1', false, undefined],
    [task.id, false, task.id],
  ]);
});

it('names what goes, deleting local tasks and removing a mix', () => {
  const local = picked({ ...generalTicket }, { task });

  expect(bulkOffers([picked(chat('a')), picked(chat('b'))]).remove.label).toBe('Remove 2 chats');
  expect(bulkOffers([local, local]).remove.label).toBe('Delete 2 local tasks');
  expect(bulkOffers([local, picked(chat('a')), picked(jira('PROJ-1'))]).remove.label).toBe(
    'Remove 3 conversations',
  );
});

it('says what a removal takes along, and what stays', () => {
  const tickets = [picked(jira('PROJ-1')), picked(chat('a'))];

  expect(bulkRemoval(tickets, [])).toEqual({
    verb: 'Remove',
    title: 'Remove 2 conversations?',
    notes: [
      'Visor stops each one and they leave the list. Their artifacts are deleted. Their files, worktrees and branches stay on disk, and Jira is not changed.',
    ],
  });

  const { title, notes } = bulkRemoval(tickets, [
    { runs: true, seen: ['run-1'] },
    { runs: false, seen: ['run-2'] },
  ]);

  expect(title).toBe('Remove 2 conversations and their runs?');
  expect(notes.slice(1)).toEqual([
    'Their runs leave with them.',
    'Runs still working stay as conversations of their own.',
  ]);
});

it('speaks of one when only one is left', () => {
  const left = [picked(chat('a'))];

  expect(bulkOffers(left).remove.label).toBe('Remove 1 chat');

  expect(bulkRemoval(left, [{ runs: true, seen: ['run-1'] }])).toEqual({
    verb: 'Remove',
    title: 'Remove 1 chat and its runs?',
    notes: [removeNote(chat('a')), 'Its runs leave with it.'],
  });
});

it('says when a worktree goes with the VM made for it', () => {
  const inVm = {
    ...chat('a'),
    workspace: '/in-vm/work/shop.worktrees/fix',
    workspaceMode: 'worktree' as const,
  };

  expect(removeNote(inVm)).toContain('its commits stay in a branch on this computer.');
  expect(bulkRemoval([picked(inVm), picked(chat('b'))], []).notes[0]).toContain(
    'A worktree with its own VM goes with its last chat',
  );
  expect(removeNote({ ...inVm, workspaceMode: 'folder' })).toContain('branch stay on disk.');
});

it('offers Mark done and copying only when every one can take it', () => {
  const mixed = bulkOffers([picked(jira('PROJ-1')), picked(chat('a'))]);

  expect([mixed.finish, mixed.copyKeys, mixed.copyLinks]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(bulkOffers([picked(jira('PROJ-1')), picked(jira('PROJ-2'))]).copyKeys?.label).toBe(
    'Copy ticket keys',
  );
});
