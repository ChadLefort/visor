/** @vitest-environment happy-dom */
import { expect, it, vi } from 'bun:test';

import { act, screen } from '@testing-library/react';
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

it('says whose pane it is, and that its agent is using it while a tool runs', async () => {
  await renderPane({ name: 'Mac' });

  // Whatever the board said before this page loaded is no news of a tool running now.
  expect(screen.getByRole('status').textContent).toMatch(/^On this (Mac|computer) for Cake$/);

  vi.useFakeTimers();
  restoreAfterTest(() => vi.useRealTimers());
  act(() => screen.getByRole('button', { name: 'Drive' }).click());
  expect(screen.getByRole('status').textContent).toBe("Cake's agent is using this pane");

  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByRole('status').textContent).toMatch(/^On this (Mac|computer) for Cake$/);
});

it("offers picking only in this computer's own pane", async () => {
  const own = await renderPane();

  expect(screen.getByRole('button', { name: 'Pick an element for Visor' })).toBeTruthy();
  own.unmount();

  await renderPane({ name: 'Mac' });

  expect(screen.queryByRole('button', { name: 'Pick an element for Visor' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Capture the page for Visor' })).toBeNull();
});
