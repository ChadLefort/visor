/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { runShortcut } from '@visor/ui/commands/registry';
import { isMac } from '@visor/ui/keys/keymap';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { pageSearchClient, PageSearchFixture, pageSearchRoutes } from './PageSearch.fixture';

// The desktop page, as the fixture page shows it at 1280px. Phone widths, the sheets, and how the
// field opens stay in PageSearch.browser.ts.

// The app's shortcuts, like ⌘F for the page's search, as the fixture page dispatches them.
const shortcuts = (event: KeyboardEvent) => {
  if (runShortcut(event)) event.preventDefault();
};

beforeEach(() => document.addEventListener('keydown', shortcuts));
afterEach(() => document.removeEventListener('keydown', shortcuts));

const openSearch = async (route: string, stack?: string) => {
  const view = await renderWebComponent(<PageSearchFixture />, {
    route,
    routes: pageSearchRoutes,
    queryClient: pageSearchClient(stack),
    handleRequest: (request) =>
      new URL(request.url).pathname.startsWith('/api/')
        ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
        : undefined,
  });

  const field = () => document.querySelector<HTMLInputElement>('.page-search input[type=search]');

  const input = () => {
    const found = field();

    if (!found) throw new Error('The search field is missing.');

    return found;
  };

  const element = (selector: string) => {
    const found = document.querySelector<HTMLElement>(selector);

    if (!found) throw new Error(`${selector} is missing.`);

    return found;
  };

  const search = () => view.router.state.location.search;
  const focused = () => waitFor(() => expect(document.activeElement).toBe(input()));
  const text = () => document.body.textContent ?? '';

  // Selects what the field holds and types over it, or deletes it for an empty value.
  const replaceQuery = async (value: string) => {
    const current = input();

    await act(async () => current.focus());

    if (value)
      await view.user.type(current, value, {
        initialSelectionStart: 0,
        initialSelectionEnd: current.value.length,
      });
    else await view.user.clear(current);
  };

  const statusMenu = () =>
    view.aria.createTester('Menu', {
      root: element('[aria-label^="Status"]'),
      interactionType: 'mouse',
    });

  const toggleStatus = async (status: string) => {
    const menu = statusMenu();

    if (!menu.getMenu()) await menu.open();

    await menu.toggleOptionSelection({
      option: element(`[role="menuitemcheckbox"][data-key="${status}"]`),
      menuSelectionMode: 'multiple',
      closesOnSelect: false,
    });
  };

  // A choice leaves the filter menu open, so Escape puts it away.
  const closeMenu = async () => {
    await view.user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  };

  const navigate = (action: 'back' | 'forward' | 'dialog' | 'keyboard') =>
    view.user.click(element(`[data-navigation="${action}"]`));

  await waitFor(() => expect(document.querySelector('.page-search')).not.toBeNull());

  return {
    ...view,
    field,
    input,
    element,
    search,
    focused,
    text,
    replaceQuery,
    toggleStatus,
    closeMenu,
    navigate,
  };
};

type Page = Awaited<ReturnType<typeof openSearch>>;

for (const view of ['jira', 'github']) {
  it(`${view} search keeps filters and clears independently`, async () => {
    const filters =
      view === 'jira'
        ? { type: 'Bug', people: ['owner', ''] }
        : { repo: 'example/site', label: 'bug', show: 'ready' };

    const query = new URLSearchParams(
      Object.entries(filters).map(([key, value]) => [
        key,
        typeof value === 'string' ? value : JSON.stringify(value),
      ]),
    );

    const page = await openSearch(`/${view}/?${query}`);
    const { user, input, element, search, focused, text } = page;

    expect(page.field()).toBeNull();
    await user.click(element('.conversation-search-trigger'));
    await focused();
    await user.keyboard('dialog');
    await waitFor(() => expect(search()).toEqual({ ...filters, q: 'dialog' }));
    await waitFor(() => {
      expect(text()).toContain('Repair dialog');
      expect(text()).not.toContain('Repair keyboard');
    });
    await user.click(element('[aria-label="Clear search"]'));
    await focused();
    await waitFor(() => expect(search()).toEqual(filters));
    await user.keyboard('no matching item');
    await waitFor(() => expect(search().q).toBe('no matching item'));
    await waitFor(() => {
      expect(text()).not.toContain('Repair dialog');
      expect(text()).not.toContain('Repair keyboard');
    });
    await user.click(element('[aria-label="Clear filters"]'));
    await waitFor(() => expect(search()).toEqual({ q: 'no matching item' }));
    await act(async () => input().focus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(search()).toEqual({}));
    await waitFor(() => {
      expect(text()).toContain('Repair dialog');
      expect(text()).toContain('Repair keyboard');
    });
    await focused();
    await user.click(element('[aria-label="Close search"]'));
    await waitFor(() => expect(page.field()).toBeNull());
    expect(document.activeElement?.matches('.conversation-search-trigger')).toBe(true);
    await user.keyboard(isMac() ? '{Meta>}f{/Meta}' : '{Control>}f{/Control}');
    await focused();
    await user.tab();
    await user.tab();
    await waitFor(() => expect(page.field()).toBeNull());
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Refresh');
  });
}

it('Jira search keeps the submitted query and status until Enter or clear', async () => {
  const page = await openSearch('/jira/?tab=search&search=dialog&status=In%20Progress&q=board');
  const { user, input, element, search, focused } = page;
  const rows = () => document.querySelectorAll('.page-rows .page-row');

  expect(input().value).toBe('dialog');
  await user.click(element('.conversation-search-trigger'));
  await focused();
  await page.replaceQuery('  keyboard  ');
  expect(search()).toEqual({ tab: 'search', search: 'dialog', status: 'In Progress', q: 'board' });
  await user.keyboard('{Enter}');
  await waitFor(() => expect(search().search).toBe('keyboard'));
  expect(search()).toEqual({ tab: 'search', search: 'keyboard', q: 'board' });
  await user.click(element('.page-tabs a:first-of-type'));
  await waitFor(() => expect(page.field()?.value).toBe('board'));
  await user.click(element('.page-tabs a:last-of-type'));
  await waitFor(() => expect(page.field()?.value).toBe('keyboard'));
  await page.toggleStatus('In Progress');
  await waitFor(() => expect(search().status).toBe('In Progress'));
  await waitFor(() => expect(rows()).toHaveLength(1));
  // Another status widens the results, with the menu still open.
  expect(screen.getByRole('menu')).toBeDefined();
  await page.toggleStatus('In Review');
  await waitFor(() => expect(search().status).toEqual(['In Progress', 'In Review']));
  await waitFor(() => expect(rows()).toHaveLength(2));
  await page.closeMenu();
  expect(element('[aria-label^="Status"]').getAttribute('aria-label')).toBe(
    'Status: In Progress, In Review',
  );
  expect(input().value).toBe('keyboard');
  await user.click(element('[aria-label="Clear search"]'));
  await focused();
  await waitFor(() => expect(search().search).toBeUndefined());
  expect(search()).toEqual({ tab: 'search', q: 'board' });
});

it('a GitHub stack opens from All PRs to its timeline', async () => {
  const { user, element, search } = await openSearch('/github/', 'stack');
  const toggle = () => element('.pull-stack-toggle');

  await user.click(screen.getByRole('link', { name: /All PRs/ }));
  await waitFor(() => expect(search().tab).toBe('all'));
  expect(element('.page-tabs [aria-current="page"]').textContent).toBe('All PRs4');
  await waitFor(() => expect(document.querySelector('.pull-stack-toggle')).not.toBeNull());
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  await user.click(toggle());
  await waitFor(() => expect(toggle().getAttribute('aria-expanded')).toBe('true'));
  await waitFor(() => expect(document.querySelector('.pull-stack-timeline')).not.toBeNull());
  expect(document.querySelector('.page-rows .diff-stat')).toBeNull();
});

it('a GitHub stack with a failing part starts open', async () => {
  await openSearch('/github/', 'attention');
  await waitFor(() => expect(document.querySelector('.pull-stack-toggle')).not.toBeNull());
  expect(document.querySelector('.pull-stack-toggle')?.getAttribute('aria-expanded')).toBe('true');
});

const expectJiraQuery = async (
  { search, input }: Page,
  value: string,
  query?: string,
  status?: string,
) => {
  await waitFor(() => {
    expect(search().search).toBe(query);
    expect(search().status).toBe(status);
  });
  expect(search()).toEqual({
    tab: 'search',
    q: 'board',
    ...(query ? { search: query } : {}),
    ...(status ? { status } : {}),
  });
  expect(input().value).toBe(value);
  expect(input().dataset.searchInstance).toBe('original');
};

// Marks the field, so a remount shows as the mark gone.
const openMarkedSearch = async (route: string) => {
  const page = await openSearch(route);

  await page.user.click(page.element('.conversation-search-trigger'));
  await page.focused();
  page.input().dataset.searchInstance = 'original';

  return page;
};

it('Jira query navigation discards drafts without remounting or losing focus', async () => {
  const page = await openMarkedSearch('/jira/?tab=search&q=board');
  const { user, focused, replaceQuery, navigate } = page;

  await replaceQuery('dialog');
  await expectJiraQuery(page, 'dialog');
  await user.keyboard('{Enter}');
  await expectJiraQuery(page, 'dialog', 'dialog');
  await focused();
  await navigate('dialog');
  await expectJiraQuery(page, 'dialog', 'dialog', 'In Progress');
  await focused();
  await replaceQuery('keyboard');
  await expectJiraQuery(page, 'keyboard', 'dialog', 'In Progress');
  await user.keyboard('{Enter}');
  await expectJiraQuery(page, 'keyboard', 'keyboard');
  await focused();
  await replaceQuery('discard this draft');
  await page.toggleStatus('In Review');
  await expectJiraQuery(page, 'discard this draft', 'keyboard', 'In Review');
  await page.closeMenu();
  await act(async () => page.input().focus());
  await navigate('back');
  await expectJiraQuery(page, 'dialog', 'dialog');
  await focused();
  await navigate('forward');
  await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
  await focused();
  await replaceQuery('another discarded draft');
  await navigate('dialog');
  await expectJiraQuery(page, 'dialog', 'dialog', 'In Progress');
  await focused();
  await navigate('back');
  await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
  await focused();
  await navigate('forward');
  await expectJiraQuery(page, 'dialog', 'dialog', 'In Progress');
  await focused();
});

it('Jira query navigation handles empty and trimmed drafts', async () => {
  const page = await openMarkedSearch(
    '/jira/?tab=search&search=dialog&status=In%20Progress&q=board',
  );

  const { user, focused, replaceQuery, navigate } = page;

  await replaceQuery('  dialog  ');
  await user.keyboard('{Enter}');
  await expectJiraQuery(page, 'dialog', 'dialog');
  await focused();
  await replaceQuery('');
  await expectJiraQuery(page, '', 'dialog');
  await navigate('keyboard');
  await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
  await focused();
  await navigate('back');
  await expectJiraQuery(page, 'dialog', 'dialog');
  await focused();
  await navigate('forward');
  await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
  await focused();
  await replaceQuery('   ');
  await expectJiraQuery(page, '   ', 'keyboard', 'In Review');
  await user.keyboard('{Enter}');
  await expectJiraQuery(page, '');
  await focused();
  await navigate('back');
  await expectJiraQuery(page, 'dialog', 'dialog');
  await focused();
  await navigate('forward');
  await expectJiraQuery(page, '');
  await focused();
  await replaceQuery('discarded');
  await user.click(page.element('[aria-label="Clear search"]'));
  await expectJiraQuery(page, '');
  await focused();
  await user.keyboard('{Enter}');
  await expectJiraQuery(page, '');
  await focused();
});

it('restores GitHub Actions search and preserves run filters when clearing', async () => {
  const { user, input, element, search, focused } = await openSearch(
    '/github/?tab=actions&q=dialog&repo=example/site&workflow=CI&show=passed',
  );

  expect(input().value).toBe('dialog');
  await user.click(element('[aria-label="Clear search"]'));
  await focused();
  await waitFor(() => expect(search().q).toBeUndefined());
  expect(search()).toEqual({
    tab: 'actions',
    repo: 'example/site',
    workflow: 'CI',
    show: 'passed',
  });
});
