/** @vitest-environment happy-dom */
import { expect, it, vi } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/types';
import { restoreAfterTest } from '@visor/testing/render.fixture';
import { type FC, useState } from 'react';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { BrowserPane } from './BrowserPane';

const browser = {
  id: 'tab',
  url: 'https://example.test/',
  tabs: [{ id: 'tab', url: 'https://example.test/', title: 'Example' }],
};

type PaneProps = { host?: NonNullable<Ticket['browser']>['host'] };

// The pane as the board shows it, with a button standing in for the agent's next tool call.
const Pane: FC<PaneProps> = ({ host }) => {
  const [driven, setDriven] = useState(1000);

  return (
    <>
      <button type="button" onClick={() => setDriven(driven + 1)}>
        Drive
      </button>
      <BrowserPane
        ticketKey="PROJ-1"
        browser={{ ...browser, ...(host && { host, driven }) }}
        expanded={false}
        onExpandedChange={() => {}}
      />
    </>
  );
};

const renderPane = (host?: PaneProps['host']) =>
  renderWebComponent(<Pane host={host} />, {
    desktop: fakeDesktopBridge({
      instances: [
        { name: 'Mac', url: 'http://127.0.0.1:3141' },
        { name: 'Cake', url: location.origin },
      ],
    }),
  });

const EXPLAINED =
  /^Cake's agent is using this (Mac|computer)'s browser pane\. Sign-ins here stay on this (Mac|computer), in a profile only this chat uses\.$/;

// Hovering opens it too, as for any tooltip, which happy-dom's pointer events can't show.
it('says whose pane it is on keyboard focus and on a press', async () => {
  const { user } = await renderPane({ name: 'Mac' });
  const host = screen.getByRole('button', { name: 'Browser pane used by Cake' });

  for (let step = 0; step < 20 && document.activeElement !== host; step++) await user.tab();

  expect(document.activeElement).toBe(host);
  expect((await screen.findByRole('tooltip')).textContent).toMatch(EXPLAINED);
  act(() => host.blur());
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

  // A touch has no hover, so a press opens it.
  await user.pointer({ keys: '[TouchA]', target: host });
  expect((await screen.findByRole('tooltip')).textContent).toMatch(EXPLAINED);
});

it("lights up while the other instance's agent drives the pane", async () => {
  await renderPane({ name: 'Mac' });

  const host = screen.getByRole('button', { name: 'Browser pane used by Cake' });

  // Whatever the board said before this page loaded is no news of a tool running now.
  expect(host.dataset.driving).toBeUndefined();

  vi.useFakeTimers();
  restoreAfterTest(() => vi.useRealTimers());
  act(() => screen.getByRole('button', { name: 'Drive' }).click());
  expect(host.dataset.driving).toBe('true');

  act(() => vi.advanceTimersByTime(5000));
  expect(host.dataset.driving).toBeUndefined();
});

it("says a linked pane's sign-out is that chat's alone, and a project's is shared", async () => {
  const linked = await renderPane({ name: 'Mac' });

  await linked.user.click(screen.getByRole('button', { name: 'Sign out of this browser' }));
  expect(
    screen.getByRole('heading', { name: "Sign out of this chat's browser pane?" }),
  ).toBeTruthy();
  expect(screen.getByText(/Its sign-ins are kept only for this chat\.$/)).toBeTruthy();
  linked.unmount();

  const own = await renderPane();

  await own.user.click(screen.getByRole('button', { name: 'Sign out of this browser' }));
  expect(screen.getByRole('heading', { name: 'Sign out of this browser?' })).toBeTruthy();
  expect(screen.getByText(/so they're signed out too\.$/)).toBeTruthy();
});

it("offers picking only in this computer's own pane", async () => {
  const own = await renderPane();

  expect(screen.getByRole('button', { name: 'Pick an element for Visor' })).toBeTruthy();
  own.unmount();

  await renderPane({ name: 'Mac' });

  expect(screen.queryByRole('button', { name: 'Pick an element for Visor' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Capture the page for Visor' })).toBeNull();
});
