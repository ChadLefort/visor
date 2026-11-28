/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { controlledTabsKey } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { ConnectedTab } from './ConnectedTab';

const KEY = 'chat:fixture';
const TABS_PATH = `/api/browser-extension/tabs/${KEY}`;

type Tabs = { sourceOrigin: string | null }[];

// Renders the chip once its first read of the conversation's tabs has settled.
const open = async (tabs: Tabs) => {
  const paths: string[] = [];

  const view = renderComponent(<ConnectedTab conversationKey={KEY} />, {
    wrapper: PreferencesProvider,
    handleRequest: (request) => {
      const path = decodeURIComponent(new URL(request.url).pathname);

      if (!path.startsWith('/api/')) return;

      paths.push(path);

      return Response.json({ tabs });
    },
  });

  await waitFor(() =>
    expect(view.queryClient.getQueryState(controlledTabsKey(KEY))?.status).toBe('success'),
  );
  expect(paths).toEqual([TABS_PATH]);

  return view;
};

const chip = () => document.querySelector<HTMLElement>('.connected-tab');

it('stays out of the heading while no tab is under agent control', async () => {
  await open([]);
  expect(chip()).toBeNull();
});

it('shows the Chrome mark and site, labelled for who can control it', async () => {
  await open([{ sourceOrigin: 'https://source.test' }]);
  await waitFor(() => expect(chip()?.textContent).toBe('source.test'));
  expect(chip()?.querySelector('svg')).not.toBeNull();
  expect(chip()?.getAttribute('aria-label')).toBe('An agent can control Chrome on source.test');
});

it('names the control in the app tooltip on hover, not a native title', async () => {
  const { user } = await open([{ sourceOrigin: 'https://source.test' }]);

  const shown = await waitFor(() => {
    const found = chip();

    if (!found) throw new Error('The chip is missing.');

    return found;
  });

  expect(shown.title).toBe('');
  // A mouse moving in from elsewhere on the page, as React Aria shows tooltips only for a pointer.
  await user.pointer({ target: document.body });
  await user.hover(shown);
  await waitFor(() =>
    expect(document.querySelector('[role=tooltip]')?.textContent).toBe(
      'An agent can control Chrome on source.test',
    ),
  );
});

it('counts tabs when several are under control', async () => {
  await open([{ sourceOrigin: 'https://source.test' }, { sourceOrigin: null }]);
  await waitFor(() => expect(chip()?.textContent).toBe('2 tabs'));
  expect(chip()?.getAttribute('aria-label')).toBe('An agent can control Chrome on 2 tabs');
});
