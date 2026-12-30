/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { BrowserPane } from './BrowserPane';

it('sends the visible tab when picking, cancels on tab switch, and restores selection if tab switch fails', async () => {
  const pickBodies: unknown[] = [];
  const signals: AbortSignal[] = [];
  let failTab = false;

  const twoTabs = {
    id: 'tab-1',
    url: 'https://one.test/',
    active: 'tab-1',
    tabs: [
      { id: 'tab-1', url: 'https://one.test/', title: 'First' },
      { id: 'tab-2', url: 'https://two.test/', title: 'Second' },
    ],
  };

  const { user } = await renderWebComponent(
    <BrowserPane
      ticketKey="PROJ-1"
      browser={twoTabs}
      expanded={false}
      onExpandedChange={() => {}}
    />,
    {
      desktop: fakeDesktopBridge(),
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (pathname === '/api/tickets/PROJ-1/browser-pick') {
          pickBodies.push(await request.json());
          signals.push(request.signal);

          return new Promise<Response>((_resolve, reject) => {
            request.signal.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        }

        if (pathname === '/api/tickets/PROJ-1/browser-tab') {
          return failTab
            ? Response.json({ error: 'Tab switch failed.' }, { status: 500 })
            : Response.json({ ok: true });
        }

        return undefined;
      },
    },
  );

  await user.click(screen.getByRole('button', { name: 'Pick an element for Visor' }));
  await waitFor(() => expect(pickBodies).toEqual([{ mode: 'element', tab: 'tab-1' }]));
  expect(screen.getByRole('status').textContent).toContain('Click an element in the page');

  await user.click(screen.getByRole('radio', { name: 'Second' }));
  await waitFor(() => expect(signals[0]?.aborted).toBe(true));
  expect(screen.queryByText(/Click an element in the page/)).toBeNull();

  failTab = true;
  await user.click(screen.getByRole('radio', { name: 'First' }));
  await user.click(screen.getByRole('radio', { name: 'Second' }));
  await waitFor(() =>
    expect(screen.getByRole('radio', { name: 'First' }).getAttribute('aria-checked')).toBe('true'),
  );
});
