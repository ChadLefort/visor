import { describe, expect, it, mock } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket, task } from '@visor/shared/home/dashboard.fixture';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';

import { bulkMenuSections, pickedItems, removeLabel } from './menu';
import type { Picked } from './menu';

const jira = (key: string, extra: Partial<Ticket> = {}): Ticket => ({
  ...generalTicket,
  key,
  source: 'jira',
  kind: 'coding',
  ...extra,
});

const chat = (key: string, extra: Partial<Ticket> = {}): Ticket => ({
  ...generalTicket,
  key,
  kind: 'chat',
  ...extra,
});

const snoozed = { snoozedUntil: '2099-01-01T00:00:00.000Z' };

const actions = () => ({
  setPinned: mock(),
  snooze: mock(),
  unsnooze: mock(),
  markDone: mock(),
  setArchived: mock(),
  copyKeys: mock(),
  copyLinks: mock(),
  remove: mock(),
  pending: false,
});

const items = (sections: ReturnType<typeof bulkMenuSections>) =>
  sections.flat().filter((item): item is ContextMenuItem => Boolean(item));

const ids = (sections: ReturnType<typeof bulkMenuSections>) => items(sections).map(({ id }) => id);

const label = (sections: ReturnType<typeof bulkMenuSections>, id: string) =>
  items(sections).find((item) => item.id === id)?.label;

const picked = (ticket: Ticket, extra: Partial<Picked> = {}): Picked => ({
  ticket,
  pinned: false,
  ...extra,
});

describe('pickedItems', () => {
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
});

describe('bulkMenuSections', () => {
  it('offers only what works for all of them, never opening one', () => {
    const sections = bulkMenuSections([picked(jira('PROJ-1')), picked(chat('chat-1'))], actions());

    expect(ids(sections)).toEqual(['pin', 'snooze', 'archive', 'remove']);
  });

  it('copies keys and links when every row is a Jira ticket', () => {
    const sections = bulkMenuSections([picked(jira('PROJ-1')), picked(jira('PROJ-2'))], actions());

    expect(ids(sections)).toEqual([
      'pin',
      'snooze',
      'mark-done',
      'archive',
      'copy-keys',
      'copy-links',
      'remove',
    ]);
    expect(label(sections, 'remove')).toBe('Remove 2 tickets');
  });

  it('pins them all if any is unpinned, and unpins them once all are', () => {
    const some = actions();

    const mixed = bulkMenuSections(
      [picked(jira('PROJ-1'), { pinned: true }), picked(jira('PROJ-2'))],
      some,
    );

    expect(label(mixed, 'pin')).toBe('Pin');
    items(mixed)
      .find((item) => item.id === 'pin')
      ?.onAction?.();
    expect(some.setPinned).toHaveBeenCalledWith(true);

    const all = bulkMenuSections(
      [picked(jira('PROJ-1'), { pinned: true }), picked(chat('chat-1'), { pinned: true })],
      actions(),
    );

    expect(label(all, 'pin')).toBe('Unpin');
  });

  it('unsnoozes only when every row is snoozed', () => {
    expect(
      ids(bulkMenuSections([picked(chat('a', snoozed)), picked(chat('b', snoozed))], actions())),
    ).toContain('unsnooze');
    expect(
      ids(bulkMenuSections([picked(chat('a', snoozed)), picked(chat('b'))], actions())),
    ).toContain('snooze');
  });

  it('archives them all if any is out, and brings them back once all are archived', () => {
    const archived = { archivedAt: '2026-01-01T00:00:00.000Z' };
    const some = actions();
    const mixed = bulkMenuSections([picked(chat('a', archived)), picked(chat('b'))], some);

    items(mixed)
      .find((item) => item.id === 'archive')
      ?.onAction?.();
    expect(some.setArchived).toHaveBeenCalledWith(true);
    expect(
      ids(bulkMenuSections([picked(chat('a', archived)), picked(chat('b', archived))], actions())),
    ).toContain('unarchive');
  });

  it('marks staged tickets done only when none of them is done or a chat', () => {
    const open = jira('PROJ-1', { status: 'running' });
    const some = actions();
    const sections = bulkMenuSections([picked(open), picked(jira('PROJ-2'))], some);

    expect(ids(sections)).toContain('mark-done');
    items(sections)
      .find((item) => item.id === 'mark-done')
      ?.onAction?.();
    expect(some.markDone).toHaveBeenCalled();
    expect(
      ids(
        bulkMenuSections(
          [picked(open), picked(jira('PROJ-2', { status: 'completed' }))],
          actions(),
        ),
      ),
    ).not.toContain('mark-done');
    expect(ids(bulkMenuSections([picked(open), picked(chat('a'))], actions()))).not.toContain(
      'mark-done',
    );
  });

  it('turns snooze off while a wake is sending', () => {
    const sections = bulkMenuSections([picked(chat('a')), picked(chat('b'))], {
      ...actions(),
      pending: true,
    });

    expect(items(sections).find((item) => item.id === 'snooze')?.isDisabled).toBe(true);
  });
});

describe('removeLabel', () => {
  it('names what goes, deleting local tasks and removing a mix', () => {
    const local = picked({ ...generalTicket }, { task });

    expect(removeLabel([picked(chat('a')), picked(chat('b'))])).toBe('Remove 2 chats');
    expect(removeLabel([local, local])).toBe('Delete 2 local tasks');
    expect(removeLabel([local, picked(chat('a')), picked(jira('PROJ-1'))])).toBe(
      'Remove 3 conversations',
    );
  });
});
