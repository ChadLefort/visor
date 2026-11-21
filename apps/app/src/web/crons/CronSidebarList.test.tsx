/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { DashboardSearchSchema } from '@/web/router/search';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { cronSidebarData, CronSidebarFixture, cronSidebarRoutes } from './CronSidebarList.fixture';

// Every conversation in the fixture was updated at the same moment, so they go by key.
const SHARED = [
  'Finished cron response',
  'Blocked cron response',
  'Unrelated chat requiring attention',
];

const openSidebar = async (density: 'comfortable' | 'compact') => {
  const data = cronSidebarData(density);

  const view = await renderWebComponent(<CronSidebarFixture data={data} />, {
    dashboard: data,
    route: '/bot',
    validateSearch: DashboardSearchSchema,
    routes: cronSidebarRoutes,
    // Needs you is left to the render's own answer, from the dashboard.
    handleRequest: (request) => {
      const path = new URL(request.url).pathname;

      return path.startsWith('/api/') && path !== '/api/needs'
        ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
        : undefined;
    },
  });

  const trigger = () => screen.getByRole('button', { name: /^Filter cron conversations/ });

  // The search can put a new trigger in place, so each use finds the one showing.
  const filters = () =>
    view.aria.createTester('Menu', { root: trigger(), interactionType: 'mouse' });

  const rows = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
  const shared = () => rows('.sidebar-priority .chat-item');
  const scoped = () => rows('.sidebar-route-content .chat-item');

  const counts = () =>
    filters()
      .getOptions()
      .map((item) => ({
        label: item.querySelector('[slot="label"]')?.textContent,
        count: Number(item.querySelector('.filter-chip-count')?.textContent),
      }));

  const expectRows = (sharedRows: number, scopedRows: number) =>
    waitFor(() => {
      expect(shared()).toHaveLength(sharedRows);
      expect(scoped()).toHaveLength(scopedRows);
    });

  const expectSharedAttention = () => {
    expect(shared().map((row) => row.querySelector('.ticket-summary')?.textContent)).toEqual(
      SHARED,
    );
    expect(screen.getAllByRole('grid', { name: 'Needs you' })).toHaveLength(1);
  };

  const searchMorning = async () => {
    await view.user.click(screen.getByRole('button', { name: 'Search cron conversations' }));
    await waitFor(() => expect(document.activeElement?.matches('input[type=search]')).toBe(true));
    await view.user.keyboard('morning');
    await expectRows(3, 1);
  };

  // A choice leaves the menu open for more, so Escape closes it.
  const chooseFilter = async (label: string, scopedRows: number) => {
    const menu = filters();

    if (!menu.getMenu()) await menu.open();

    await menu.toggleOptionSelection({
      option: label,
      menuSelectionMode: 'multiple',
      closesOnSelect: false,
    });
    expect(trigger().getAttribute('aria-label')).toBe(`Filter cron conversations: ${label}`);
    await expectRows(3, scopedRows);
    await view.user.keyboard('{Escape}');
    expect(menu.getMenu()).toBeNull();
  };

  const path = () => view.router.state.location.pathname;
  const row = (text: string) => shared().find((item) => item.textContent?.includes(text));

  await expectRows(3, 3);
  // Needs you settles once the linked instances' read answers, which can come after the rows.
  await waitFor(() =>
    expect(screen.queryByRole('status', { name: 'Loading Needs you' })).toBeNull(),
  );

  return {
    ...view,
    trigger,
    filters,
    scoped,
    counts,
    path,
    row,
    expectRows,
    expectSharedAttention,
    searchMorning,
    chooseFilter,
  };
};

for (const density of ['comfortable', 'compact'] as const) {
  it(`shows each Bot conversation once across shared and scoped groups (${density})`, async () => {
    const { filters, counts, expectSharedAttention } = await openSidebar(density);
    const list = (name: string) => screen.getByRole('grid', { name });

    expect(
      [...document.querySelectorAll('.ticket-list')].map((item) => item.getAttribute('aria-label')),
    ).toEqual(['Needs you', 'Needs attention', 'Recent runs']);
    expectSharedAttention();

    const failed = within(list('Needs attention')).getAllByRole('row')[0];

    expect(failed?.getAttribute('aria-label')).toContain('Run failed');
    expect(failed?.querySelector('.ticket-summary')?.textContent).toBe('Nightly cleanup');
    expect(
      within(list('Recent runs')).getAllByRole('row')[0]?.getAttribute('aria-label'),
    ).toContain('Active cron · Created');

    await filters().open();
    expect(counts()).toEqual([
      { label: 'Needs attention', count: 2 },
      { label: 'Working', count: 2 },
      { label: 'Answered', count: 2 },
    ]);
  });
}

it('keeps contextual counts and project navigation while a search narrows the list', async () => {
  const sidebar = await openSidebar('comfortable');

  await sidebar.searchMorning();
  await sidebar.filters().open();
  expect(sidebar.counts()).toEqual([
    { label: 'Needs attention', count: 1 },
    { label: 'Working', count: 1 },
    { label: 'Answered', count: 1 },
  ]);
  await sidebar.chooseFilter('Working', 1);
  expect(sidebar.scoped()[0]?.getAttribute('aria-label')).toContain('Morning briefing');
  sidebar.expectSharedAttention();

  await sidebar.user.click(screen.getByRole('button', { name: 'Clear filters' }));
  await waitFor(() =>
    expect(sidebar.trigger().getAttribute('aria-label')).toBe('Filter cron conversations'),
  );
  await sidebar.expectRows(3, 1);
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('morning');

  await sidebar.chooseFilter('Working', 1);

  const project = sidebar.scoped()[0];

  if (!project) throw new Error('The project chat is missing.');

  await sidebar.user.click(project);
  await waitFor(() => expect(sidebar.path()).toBe('/projects/chat-project'));
});

it('opens a blocked chat from the shared group', async () => {
  const sidebar = await openSidebar('comfortable');
  const blocked = sidebar.row('Blocked cron response');

  if (!blocked) throw new Error('The blocked chat is missing.');

  await sidebar.user.click(blocked);
  await waitFor(() => expect(sidebar.path()).toBe('/chat/chat-blocked'));
});

it('keeps shared attention when a scoped search matches only a shared finished chat', async () => {
  const sidebar = await openSidebar('comfortable');

  await sidebar.searchMorning();
  await sidebar.chooseFilter('Answered', 0);
  sidebar.expectSharedAttention();
  expect(document.querySelector('.sidebar-route-content')?.textContent).not.toContain(
    'No matching cron conversations',
  );

  const finished = sidebar.row('Finished cron response');

  if (!finished) throw new Error('The finished chat is missing.');

  await sidebar.user.click(finished);
  await waitFor(() => expect(sidebar.path()).toBe('/chat/chat-answer'));
});
