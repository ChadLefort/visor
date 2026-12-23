/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import { NEW_TAB_SECTIONS } from '@visor/shared/browser/new-tab-choices';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { testQueryClient } from '@visor/testing/render.fixture';

import { BrowserPane } from '~/web/browser/BrowserPane';
import { viewHandlers } from '~/web/browser/tabs';
import { desktopBrowserView, syncDesktopBrowsers } from '~/web/browser/views';
import { defineFakeWebview } from '~/web/browser/webview.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { newTabBackend, visitPages } from './new-tab-backend.fixture';

let panes = 0;

const renderNewTab = async (chosen?: Parameters<typeof newTabBackend>[0]) => {
  const key = `${generalTicket.key}-new-tab-${++panes}`;
  const opened: string[] = [];
  const backend = newTabBackend(chosen);
  const queryClient = testQueryClient();
  const browser = { id: 'tab', url: '', tabs: [{ id: 'tab', url: '', title: '' }], active: 'tab' };

  const { FakeWebview } = defineFakeWebview({
    load: (_, url) => opened.push(url),
    run: () => {},
  });

  visitPages();
  syncDesktopBrowsers(
    [{ ...generalTicket, key, browser }],
    viewHandlers(queryClient),
    [],
    undefined,
    false,
  );

  const { user } = await renderWebComponent(
    <BrowserPane ticketKey={key} browser={browser} expanded={false} onExpandedChange={() => {}} />,
    { queryClient, dashboard: backend.board(), handleRequest: backend.handleRequest },
  );

  await screen.findByRole('region', { name: 'Proxied' });

  const view = desktopBrowserView(key, 'tab');

  const loaded = (url: string) =>
    act(() => {
      if (view instanceof FakeWebview) {
        view.listeners.get('dom-ready')?.(new CustomEvent('dom-ready', { detail: url }));
      }
    });

  return { user, backend, opened, loaded };
};

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Search or enter/ });

const shownSections = () =>
  screen
    .queryAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent)
    .filter((name) => NEW_TAB_SECTIONS.some((section) => section.name === name));

it('filters every section as you type, and Return opens what the line under the field says', async () => {
  const { user, opened } = await renderNewTab();

  await user.type(field(), 'storybook');
  expect(shownSections()).toEqual(['Favorites', 'Localhost']);
  expect(screen.getByText('Return opens Storybook, localhost:6006')).toBeTruthy();

  await user.keyboard('{Enter}');
  expect(opened).toEqual(['http://localhost:6006']);
  expect(screen.queryByRole('region', { name: 'Localhost' })).toBeNull();
  expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Browser address' }).value).toBe(
    'http://localhost:6006',
  );
});

it('shows the new tab page again after going back past the first page', async () => {
  const { user, loaded } = await renderNewTab();

  await user.click(screen.getByRole('button', { name: 'Pull requests' }));
  loaded('views://internal/index.html');
  expect(screen.queryByRole('region', { name: 'Favorites' })).toBeNull();

  loaded('https://git.aperture.test/pulls');
  loaded('views://internal/index.html');
  expect(await screen.findByRole('region', { name: 'Favorites' })).toBeTruthy();
});

it('clears what was typed on Escape', async () => {
  const { user } = await renderNewTab();

  await user.type(field(), 'nothing like this');
  expect(shownSections()).toEqual([]);

  await user.keyboard('{Escape}');
  expect(field().value).toBe('');
  expect(shownSections()).toHaveLength(NEW_TAB_SECTIONS.length);
});

it('stars a row into Favorites, and takes a site out while customizing', async () => {
  const { user, backend } = await renderNewTab();
  const favorites = () => within(screen.getByRole('region', { name: 'Favorites' }));

  await user.click(screen.getByRole('button', { name: 'Add Chamber 1 to Favorites' }));
  expect(favorites().getByRole('button', { name: 'Chamber 1' })).toBeTruthy();
  await waitFor(() => expect(backend.settings.saves).toHaveLength(1));

  await user.click(screen.getByRole('button', { name: 'Customize' }));
  await user.click(
    favorites().getByRole('button', { name: 'Remove Pull requests from Favorites' }),
  );
  expect(favorites().queryByRole('button', { name: 'Pull requests' })).toBeNull();
  await waitFor(() =>
    expect(
      backend.settings.snapshot().settings.browserFavorites?.map(({ title }) => title),
    ).toEqual(['Storybook', 'Chamber 1']),
  );
});

it('changes the page beside the panel, and saves the standard sections as absent', async () => {
  const { user, backend } = await renderNewTab();

  await user.click(screen.getByRole('button', { name: 'Customize' }));
  await user.click(screen.getByRole('switch', { name: 'Show Recent' }));
  expect(shownSections()).toEqual(['Favorites', 'Proxied', 'Localhost']);

  const row = screen.getByRole('row', { name: 'Localhost' });

  act(() => row.focus());
  await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
  expect(shownSections()).toEqual(['Favorites', 'Localhost', 'Proxied']);
  await waitFor(() =>
    expect(
      backend.settings.snapshot().settings.newTabSections?.map(({ id, on }) => `${id} ${on}`),
    ).toEqual(['favorites true', 'localhost true', 'proxied true', 'recent false']),
  );

  await user.click(screen.getByRole('button', { name: 'Reset sections' }));
  expect(shownSections()).toEqual(NEW_TAB_SECTIONS.map(({ name }) => name));
  await waitFor(() => expect('newTabSections' in backend.settings.snapshot().settings).toBe(false));
});
