/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type {
  MemoryEntryChange,
  MemoryKeep,
  MemoryOverview,
  MemorySummary,
} from '@visor/shared/agents/memory';
import { toastViews } from '@visor/ui/toasts/toast';

import { settingsFixture } from '../fixtures.test-utils';
import { renderSettings } from '../settings-page.fixture';
import { BOT_NOTES, memoryOverview } from './memory.fixture';

type Sent = { changes: MemoryEntryChange[]; kept: MemoryKeep[]; reads: number };

type Options = {
  refuse?: string;
  off?: boolean;
  at?: string;
  forget?: string;
};

const STALE = 'That entry changed since this page read it.';

const changed = (memory: MemorySummary, { entry, text }: MemoryEntryChange) => {
  if (entry === undefined) return [...memory.entries, { text: text ?? '', flagged: false }];

  if (!memory.entries.some((each) => each.text === entry)) return undefined;

  return text === undefined
    ? memory.entries.filter((each) => each.text !== entry)
    : memory.entries.map((each) => (each.text === entry ? { text, flagged: false } : each));
};

const open = async (memory: MemorySummary = BOT_NOTES, options: Options = {}) => {
  let overview: MemoryOverview = {
    ...memoryOverview(),
    enabled: !options.off,
    memories: memoryOverview().memories.map((each) => (each.id === memory.id ? memory : each)),
  };

  const sent: Sent = { changes: [], kept: [], reads: 0 };

  const update = (id: string, entries: MemorySummary['entries']) => {
    overview = {
      ...overview,
      memories: overview.memories.map((each) => (each.id === id ? { ...each, entries } : each)),
    };

    return Response.json(overview);
  };

  const find = (id: string) => overview.memories.find((each) => each.id === id) ?? memory;

  const page = await renderSettings(
    options.at ?? `/settings/memory?memory=${encodeURIComponent(memory.id)}`,
    async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/settings') {
        return Response.json({ ...settingsFixture, restartRequired: false });
      }

      if (pathname === '/api/memory/overview') {
        sent.reads += 1;

        const answer = Response.json(overview);

        if (options.forget) {
          update(
            memory.id,
            find(memory.id).entries.filter((each) => each.text !== options.forget),
          );
        }

        return answer;
      }

      if (options.refuse && request.method === 'POST') {
        return Response.json({ error: options.refuse }, { status: 400 });
      }

      if (pathname === '/api/memory/entry') {
        const body = (await request.json()) as MemoryEntryChange;

        sent.changes.push(body);

        const entries = changed(find(body.id), body);

        return entries
          ? update(body.id, entries)
          : Response.json({ error: STALE, code: 'stale' }, { status: 409 });
      }

      if (pathname === '/api/memory/keep') {
        const body = (await request.json()) as MemoryKeep;

        sent.kept.push(body);

        return update(
          body.id,
          find(body.id).entries.map((entry) =>
            entry.text === body.entry ? { ...entry, kept: true as const, flagged: false } : entry,
          ),
        );
      }

      return pathname.startsWith('/api/')
        ? Response.json({ error: 'Not here' }, { status: 404 })
        : undefined;
    },
  );

  if (!options.at) await screen.findByRole('heading', { name: memory.name });

  return { ...page, sent };
};

const entries = () => [...document.querySelectorAll<HTMLElement>('.memory-entry')];

const entry = (text: string) => {
  const found = entries().find((each) => each.textContent?.includes(text));

  if (!found) throw new Error(`No entry reads ${text}.`);

  return found;
};

const press = async (page: Awaited<ReturnType<typeof open>>, text: string, button: string) =>
  page.user.click(within(entry(text)).getByRole('button', { name: button }));

const remove = async (page: Awaited<ReturnType<typeof open>>, text: string) => {
  await press(page, text, 'Remove');

  const dialog = within(await screen.findByRole('alertdialog', { name: 'Remove this entry?' }));

  await page.user.click(dialog.getByRole('button', { name: 'Remove' }));
};

it('shows a flagged entry with the review’s reason as plain text', async () => {
  await open();

  expect(entries().map((each) => each.querySelector('.memory-entry-text')?.textContent)).toEqual([
    'The staging deploy runs at noon.',
    'Atlas hosts the media stack.',
    'Cake orders go through the front desk.',
    'The turret choir rehearses on Fridays.',
    'Prefers the companion cube in grey.',
  ]);

  const flagged = entry('staging deploy');

  expect(flagged.dataset.flagged).toBe('true');
  expect(flagged.querySelector('.memory-entry-text strong')?.textContent).toBe('noon');
  expect(flagged.querySelector('.memory-entry-status')?.textContent).toBe(
    'Outdated. The deploy cron runs at <b>09:00</b> now.',
  );
  expect(flagged.querySelector('.memory-entry-status b')).toBeNull();
  expect(
    within(flagged)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['Keep', 'Edit', 'Remove']);

  expect(
    entries()
      .slice(1)
      .map((each) => each.querySelector('.memory-entry-status')?.textContent ?? null),
  ).toEqual(['Still true', "Can't tell from the code. Left as it is.", 'Kept by you', null]);
  expect(screen.getByRole('radio', { name: /Flagged/ }).textContent).toBe('Flagged1');
  expect(document.querySelector('.memory-meter-count')?.textContent).toBe(
    '183 of 2,200 characters',
  );
});

it('keeps a flagged entry, which then shows as kept', async () => {
  const page = await open();

  await press(page, 'staging deploy', 'Keep');
  await waitFor(() =>
    expect(page.sent.kept).toEqual([
      { id: 'memory', entry: 'The staging deploy runs at **noon**.' },
    ]),
  );
  await waitFor(() =>
    expect(entry('staging deploy').querySelector('.memory-entry-status')?.textContent).toBe(
      'Kept by you',
    ),
  );
});

it('removes an entry by its text, and says what it removed', async () => {
  const page = await open();

  await remove(page, 'Cake orders');
  await waitFor(() => expect(page.sent.changes).toHaveLength(1));
  expect(page.sent.changes[0]).toEqual({
    id: 'memory',
    entry: 'Cake orders go through the front desk.',
  });
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        title: 'Removed from Bot notes',
        detail: 'Cake orders go through the front desk.',
      }),
    ),
  );
});

it('edits an entry in place, closing up a blank line inside it', async () => {
  const page = await open();

  await press(page, 'Atlas hosts', 'Edit');

  const field = screen.getByRole('textbox', { name: 'Edit entry' });

  await page.user.clear(field);
  await page.user.type(field, 'Atlas hosts the media stack.{Enter}{Enter}And the wiki.');
  await page.user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(page.sent.changes).toHaveLength(1));
  expect(page.sent.changes[0]).toEqual({
    id: 'memory',
    entry: 'Atlas hosts the media stack.',
    text: 'Atlas hosts the media stack.\nAnd the wiki.',
  });
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
});

it('adds an entry, and won’t save one past the memory’s limit', async () => {
  const page = await open({ ...BOT_NOTES, limit: 200 });

  await page.user.click(screen.getByRole('button', { name: 'Add entry' }));

  const field = screen.getByRole('textbox', { name: 'New entry' });

  await page.user.type(field, 'The cake is a lie.');
  expect(
    screen.getByText(
      'That makes 203 of 200 characters. Shorten it, or remove another entry first.',
    ),
  ).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

  await page.user.clear(field);
  await page.user.type(field, 'Cake.');
  await page.user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(page.sent.changes).toEqual([{ id: 'memory', text: 'Cake.' }]));
});

it('over a lowered budget, an entry can be shortened but none added', async () => {
  const page = await open({ ...BOT_NOTES, limit: 50 });

  await press(page, 'Atlas hosts', 'Edit');

  const field = screen.getByRole('textbox', { name: 'Edit entry' });

  await page.user.clear(field);
  await page.user.type(field, 'Atlas.');
  await page.user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(page.sent.changes).toEqual([
      { id: 'memory', entry: 'Atlas hosts the media stack.', text: 'Atlas.' },
    ]),
  );

  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  await page.user.click(screen.getByRole('button', { name: 'Add entry' }));
  await page.user.type(screen.getByRole('textbox', { name: 'New entry' }), 'Cake.');
  expect(screen.getByText(/^That makes [\d,]+ of 50 characters\./)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
});

it('a refused save keeps the edit open and says why in a toast', async () => {
  const page = await open(BOT_NOTES, { refuse: 'Memory is full.' });

  await press(page, 'Atlas hosts', 'Edit');
  await page.user.type(screen.getByRole('textbox', { name: 'Edit entry' }), ' Mostly.');
  await page.user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't save the entry",
        detail: 'Memory is full.',
      }),
    ),
  );
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit entry' }).value).toBe(
    'Atlas hosts the media stack. Mostly.',
  );
});

it('says so when a memory holds nothing yet', async () => {
  await open({ ...BOT_NOTES, entries: [] });

  expect(
    screen.getByText(
      'Nothing saved yet. Visor adds entries as it learns, and you can add your own.',
    ),
  ).toBeTruthy();
  expect(screen.queryByRole('radio', { name: /Flagged/ })).toBeNull();
});

for (const [id, readers] of [
  [
    '/work/test-chamber',
    'Read by every chat, ticket and local task in /work/test-chamber and its worktrees.',
  ],
  ['projects', "Read by every project's chats, tickets and local tasks."],
] as const) {
  it(`says who reads ${id}`, async () => {
    const memory = memoryOverview().memories.find((each) => each.id === id);

    if (!memory) throw new Error(`No memory ${id}.`);

    await open(memory);

    expect(screen.getByText(/^Read by/).textContent).toBe(readers);
  });
}

it('an entry changed elsewhere says so in the server’s words and reads the memory again', async () => {
  const page = await open(BOT_NOTES, { forget: 'Atlas hosts the media stack.' });

  await remove(page, 'Atlas hosts');
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ kind: 'error', title: STALE }),
    ),
  );
  await waitFor(() =>
    expect(entries().some((each) => each.textContent?.includes('Atlas'))).toBe(false),
  );
  expect(page.sent.reads).toBeGreaterThan(1);
});

it('while an entry is edited, the other rows, Add entry and the filter wait', async () => {
  const page = await open();

  await press(page, 'Atlas hosts', 'Edit');
  await page.user.type(screen.getByRole('textbox', { name: 'Edit entry' }), ' Mostly.');

  for (const button of within(entry('Cake orders')).getAllByRole<HTMLButtonElement>('button')) {
    expect(button.disabled).toBe(true);
  }

  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add entry' }).disabled).toBe(true);

  for (const chip of screen.getAllByRole<HTMLInputElement>('radio')) {
    expect(chip.closest('[data-disabled]') ?? chip.disabled).toBeTruthy();
  }

  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit entry' }).value).toBe(
    'Atlas hosts the media stack. Mostly.',
  );
});

it('hands focus on: to Edit after Save or Cancel, and to the next entry after Remove or Keep', async () => {
  const page = await open();

  await press(page, 'Atlas hosts', 'Edit');
  await page.user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(entry('Atlas hosts')).getByRole('button', { name: 'Edit' }),
    ),
  );

  await press(page, 'Atlas hosts', 'Edit');
  await page.user.type(screen.getByRole('textbox', { name: 'Edit entry' }), ' Mostly.');
  await page.user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(entry('Mostly.')).getByRole('button', { name: 'Edit' }),
    ),
  );

  await remove(page, 'Cake orders');
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(entry('turret choir')).getByRole('button', { name: 'Edit' }),
    ),
  );

  await press(page, 'staging deploy', 'Keep');
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(entry('Mostly.')).getByRole('button', { name: 'Edit' }),
    ),
  );

  await remove(page, 'companion cube');
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add entry' })),
  );
});

it('says when memory as a whole is off, with the way back to the list', async () => {
  await open(BOT_NOTES, { off: true });

  const note = screen.getByText(/^Memory is off/);

  expect(note.textContent).toBe('Memory is off, so nothing reads or saves this. Back to Memory');
  expect(document.querySelector('.memory-page')?.hasAttribute('data-memory-off')).toBe(true);
});

it('an address naming a memory that’s gone shows the list and stops naming it', async () => {
  const page = await open(BOT_NOTES, { at: '/settings/memory?memory=%2Fwork%2Fgone' });

  await screen.findByRole('heading', { name: 'Bot, read by chats without a project' });
  await waitFor(() => expect(page.path()).toBe('/settings/memory'));
});
