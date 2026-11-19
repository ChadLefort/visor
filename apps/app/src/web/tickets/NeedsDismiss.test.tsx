/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';

import { mutedTodo, renderNeedsSidebar } from './needs-sidebar.fixture';

type Sidebar = Awaited<ReturnType<typeof renderNeedsSidebar>>;

const priority = () => {
  const section = document.querySelector<HTMLElement>('.sidebar-priority');

  if (!section) throw new Error('The Needs you section is missing.');

  return section;
};

const row = (text: string) =>
  within(priority())
    .queryAllByRole('row')
    .find((item) => item.textContent?.includes(text));

const shown = (text: string) => {
  const found = row(text);

  if (!found) throw new Error(`The ${text} row is missing.`);

  return found;
};

const count = () => Number(priority().querySelector('.ticket-heading .subtle-count')?.textContent);

const menuItems = () =>
  screen.queryByRole('menu', { name: 'Actions' })
    ? within(screen.getByRole('menu', { name: 'Actions' }))
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    : [];

const rightClick = ({ user }: Sidebar, text: string) =>
  user.pointer({ keys: '[MouseRight]', target: shown(text) });

const pressMenuItem = async ({ user }: Sidebar, label: string) => {
  await waitFor(() => expect(menuItems()).toContain(label));
  await user.click(screen.getByRole('menuitem', { name: label }));
};

// The app's toasts, in their region, which shows only while there are some.
const toasts = () => screen.queryByRole('region', { name: /notification/ });
const toast = () => toasts()?.textContent ?? '';

const show = () =>
  within(priority())
    .queryAllByRole('button')
    .find((button) => button.textContent?.includes('dismissed'));

const dismissedRows = () =>
  within(priority())
    .queryAllByRole('grid', { name: 'Dismissed' })
    .flatMap((grid) => within(grid).queryAllByRole('row'));

it('dismisses a row from its right-click menu, with Undo, and counts it out', async () => {
  const sidebar = await renderNeedsSidebar({ calendar: true });
  const before = count();

  expect(row('Dentist')).toBeDefined();

  await rightClick(sidebar, 'Dentist');
  await waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
  expect(menuItems()).toEqual(['Dismiss', "Don't suggest this"]);
  await pressMenuItem(sidebar, 'Dismiss');
  await waitFor(() => expect(row('Dentist')).toBeUndefined());

  expect(count()).toBe(before - 1);
  expect(sidebar.dismissals()).toMatchObject([
    {
      mode: 'dismiss',
      key: expect.stringMatching(/^dismiss:event:home-assistant:calendar\.family\|dentist\|1:/),
      until: expect.any(String),
    },
  ]);
  await waitFor(() => expect(toast()).toContain('Dismissed'));
  expect(toast()).toContain('Dentist');

  // Undo is the toast's, so it works though the row it came from has gone.
  await sidebar.user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(row('Dentist')).toBeDefined());
  expect(count()).toBe(before);
  expect(sidebar.dismissals()).toEqual([]);
  expect(toasts()).toBeNull();
});

it('gives two rows that read the same a toast each, whose Undo restores its own row', async () => {
  const sidebar = await renderNeedsSidebar({ calendar: true, twinTodos: true });

  const plants = () =>
    within(priority())
      .queryAllByRole('row')
      .filter((item) => item.textContent?.includes('Water the plants'));

  await waitFor(() => expect(plants()).toHaveLength(2));

  for (const _row of [1, 2]) {
    await sidebar.user.pointer({ keys: '[MouseRight]', target: plants()[0] ?? priority() });
    await pressMenuItem(sidebar, 'Dismiss');
    await waitFor(() => expect(sidebar.dismissals()).toHaveLength(_row));
  }

  await waitFor(() => expect(plants()).toHaveLength(0));

  const undos = screen.getAllByRole('button', { name: 'Undo' });

  expect(undos).toHaveLength(2);

  const [second, first] = sidebar.dismissals().map((item) => String(item.key));

  // The older toast, second in the stack, undoes the first dismissal and leaves the second.
  await sidebar.user.click(undos[1] ?? document.body);
  await waitFor(() => expect(sidebar.dismissals().map((item) => item.key)).toEqual([second]));
  expect(first).toContain('todo-12345678');
  expect(plants()).toHaveLength(1);
  await sidebar.user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(sidebar.dismissals()).toEqual([]));
  expect(plants()).toHaveLength(2);
});

it('says when Undo fails, and offers to try again', async () => {
  const sidebar = await renderNeedsSidebar({ calendar: true, undoFails: true });

  await rightClick(sidebar, 'Dentist');
  await pressMenuItem(sidebar, 'Dismiss');
  await waitFor(() => expect(row('Dentist')).toBeUndefined());
  await sidebar.user.click(await screen.findByRole('button', { name: 'Undo' }));

  const failed = await screen.findByRole('alertdialog', { name: "Couldn't undo the dismissal" });

  expect(within(failed).getByRole('alert').textContent).toContain('The server is away.');
  expect(within(failed).getByRole('button', { name: 'Try again' })).toBeDefined();
  expect(row('Dentist')).toBeUndefined();
});

// Opening the menu from the keyboard, with Vim's j and k, stays in NeedsDismiss.browser.ts.
it("mutes a row, and Show dismissed restores what's hidden, keeping keyboard focus", async () => {
  const sidebar = await renderNeedsSidebar({ calendar: true });
  const { user } = sidebar;
  const before = count();

  await rightClick(sidebar, 'Water the plants');
  await pressMenuItem(sidebar, "Don't suggest this");
  await waitFor(() => expect(row('Water the plants')).toBeUndefined());

  expect(count()).toBe(before - 1);
  expect(sidebar.dismissals()).toMatchObject([
    { mode: 'mute', key: 'mute:todo:todo-12345678-1234-4234-8234-123456789abc' },
  ]);
  await waitFor(() => expect(toast()).toContain('Not suggesting'));

  // Dismiss a second row, so restoring has a neighbor to hand focus to.
  await rightClick(sidebar, 'Dentist');
  await pressMenuItem(sidebar, 'Dismiss');
  await waitFor(() => expect(row('Dentist')).toBeUndefined());

  expect(show()?.textContent).toBe('Show dismissed (2)');
  await user.click(show() ?? priority());
  await waitFor(() => expect(show()?.getAttribute('aria-expanded')).toBe('true'));
  expect(dismissedRows().map((item) => item.textContent)).toEqual([
    expect.stringMatching(/Dentist.*Dismissed until /),
    expect.stringMatching(/Water the plants.*Not suggesting/),
  ]);

  // Restoring is the row's action from the keyboard, and keeps focus: on the next dismissed row,
  // then on the restored row.
  act(() => dismissedRows()[0]?.focus());
  await user.keyboard('{Enter}');
  await waitFor(() => expect(row('Dentist')).toBeDefined());
  await waitFor(() => {
    expect(dismissedRows()).toHaveLength(1);
    expect(document.activeElement).toBe(dismissedRows()[0]);
  });
  expect(document.activeElement?.textContent).toContain('Water the plants');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(row('Water the plants')).toBeDefined());
  await waitFor(() => expect(document.activeElement).toBe(shown('Water the plants')));
  expect(count()).toBe(before);
  expect(show()).toBeUndefined();
});

it('lists a dismissed row as Needs you does, muted, and restores it from its menu', async () => {
  const sidebar = await renderNeedsSidebar();
  const { user } = sidebar;
  const before = count();
  const live = shown('Merge fixture');

  const columns = (item: HTMLElement) => ({
    key: item.querySelector('.ticket-item-top > .mono')?.textContent,
    marked: Boolean(item.querySelector('.ticket-item-marks svg')),
    action: item.querySelector('.ticket-summary .needs-you-action')?.textContent,
  });

  const liveColumns = columns(live);

  await rightClick(sidebar, 'Merge fixture');
  await pressMenuItem(sidebar, 'Dismiss');
  await waitFor(() => expect(row('Merge fixture')).toBeUndefined());
  await user.click(show() ?? priority());
  await waitFor(() => expect(dismissedRows()).toHaveLength(1));

  const [dismissed] = dismissedRows();

  if (!dismissed) throw new Error('The dismissed row is missing.');

  expect(liveColumns).toMatchObject({ key: 'PROJ-11', marked: true });
  expect(columns(dismissed)).toEqual(liveColumns);
  expect(dismissed.className).toContain('ticket-item');
  expect(dismissed.querySelector('.needs-you-reason')?.textContent).toBe(
    'Dismissed until it changes',
  );
  expect(dismissed.querySelector('button')).toBeNull();
  // Read as put aside, not as live, and with how to bring it back.
  expect(
    within(priority()).getByRole('row', {
      name: 'Merge PR Merge fixture, Dismissed until it changes',
      description: 'Press Enter to restore it to Needs you.',
    }),
  ).toBe(dismissed);

  // The menu key opens the same menu as a right-click.
  act(() => dismissed.focus());
  await user.keyboard('{Shift>}{F10}{/Shift}');
  await waitFor(() => expect(menuItems()).toEqual(['Restore']));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(menuItems()).toEqual([]));

  await user.pointer({ keys: '[MouseRight]', target: dismissed });
  await waitFor(() => expect(menuItems()).toEqual(['Restore']));
  await pressMenuItem(sidebar, 'Restore');
  await waitFor(() => expect(row('Merge fixture')).toBeDefined());
  expect(count()).toBe(before);
  expect(sidebar.dismissals()).toEqual([]);
});

it('prunes a dismissal once what it hid is gone, after the sources load', async () => {
  const sidebar = await renderNeedsSidebar({ stale: true });

  // Pruning waits two seconds for every source to answer.
  await waitFor(
    () =>
      expect(
        sidebar.dismissalRequests.some((request) =>
          request.remove?.includes('dismiss:pull:example/storefront#99:failing:gone'),
        ),
      ).toBe(true),
    { timeout: 5000 },
  );
  expect(sidebar.dismissals()).toEqual([]);
  expect(sidebar.dismissalRequests.every((request) => !request.add?.length)).toBe(true);
});

it('says in one toast when a dismissal fails to save, and keeps the row', async () => {
  const sidebar = await renderNeedsSidebar({ calendar: true, dismissFails: true });

  await rightClick(sidebar, 'Dentist');
  await pressMenuItem(sidebar, 'Dismiss');
  await waitFor(() => expect(toast()).toContain("Couldn't dismiss Dentist"));
  expect(toast()).toContain("Couldn't save the dismissal.");
  expect(toast()).not.toContain('Undo');
  expect(within(priority()).queryByRole('alert')).toBeNull();
  expect(row('Dentist')).toBeDefined();
});

it("keeps a todo's mute while the todo is only done long ago, and prunes it once it's deleted", async () => {
  for (const state of ['done', 'deleted'] as const) {
    const sidebar = await renderNeedsSidebar({ stale: true, mutedTodo: state });

    // The closed fix's dismissal is pruned either way, so pruning has run.
    await waitFor(
      () =>
        expect(
          sidebar.dismissalRequests.some((request) =>
            request.remove?.includes('dismiss:pull:example/storefront#99:failing:gone'),
          ),
        ).toBe(true),
      { timeout: 5000 },
    );

    const removed = sidebar.dismissalRequests.flatMap((request) => request.remove ?? []);

    expect(removed.includes(`mute:todo:${mutedTodo.id}`)).toBe(state === 'deleted');
  }
});
