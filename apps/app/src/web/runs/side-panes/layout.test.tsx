/** @vitest-environment happy-dom */
import { afterEach, expect, spyOn, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastQueue, toastViews } from '@visor/ui/toasts/toast';
import { useState } from 'react';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PaneContext } from '~/web/panes/window/pane-window';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useRunSpace, useSidePanes } from './layout';

afterEach(() => toastQueue.clear());

const Run = () => {
  const [shown, setShown] = useState(true);
  const { observe, workspace } = useRunSpace();

  return (
    <>
      <button type="button" onClick={() => setShown(!shown)}>
        Toggle
      </button>
      <output>{workspace ? 'held' : 'none'}</output>
      {shown && <div ref={observe} />}
    </>
  );
};

test("the run lets go of its workspace when it's gone, and takes the new one when it's back", async () => {
  const { user } = renderComponent(<Run />);

  expect(screen.getByRole('status').textContent).toBe('held');

  await user.click(screen.getByRole('button', { name: 'Toggle' }));

  expect(screen.getByRole('status').textContent).toBe('none');

  await user.click(screen.getByRole('button', { name: 'Toggle' }));

  expect(screen.getByRole('status').textContent).toBe('held');
});

const Columns = () => {
  const { observe, width } = useRunSpace();

  return (
    <>
      <output>{width}</output>
      <div ref={observe} />
    </>
  );
};

test('a split lays the run out at its new width without waiting for the observer', () => {
  let room = 1104;

  const width = spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);

  const pane = (tiled: boolean) => (
    <PaneContext value={{ id: 'a0000000', current: true, tiled }}>
      <Columns />
    </PaneContext>
  );

  const { rerender } = renderComponent(pane(false));

  room = 548;
  rerender(pane(true));

  expect(screen.getByRole('status').textContent).toBe('548');
  width.mockRestore();
});

const Globe = () => {
  const { browserVisibility } = useSidePanes({
    ticketKey: 'PROJ-1',
    isMobile: false,
    workspace: null,
    width: 0,
  });

  return (
    <button type="button" onClick={browserVisibility.toggle}>
      {browserVisibility.label}
    </button>
  );
};

const toasts = () => Object.values(toastViews.getState());

const MAC = 'http://127.0.0.1:3141';

const renderGlobe = async (
  paneHost: string | undefined,
  handleRequest?: (request: Request) => Promise<Response | undefined>,
) => {
  if (!customElements.get('electrobun-webview')) {
    customElements.define('electrobun-webview', class extends HTMLElement {});
  }

  const switched: [string, string | undefined][] = [];

  const page = await renderWebComponent(<Globe />, {
    desktop: fakeDesktopBridge({
      instances: [
        { name: 'Mac', url: MAC },
        { name: 'Cake', url: location.origin },
      ],
      paneHost: async () => paneHost,
      switchInstance: (url, at) => switched.push([url, at]),
    }),
    handleRequest,
  });

  await act(async () => {});

  return { ...page, switched, globe: screen.getByRole('button', { name: 'Open browser' }) };
};

test("another instance's globe says this computer doesn't lend it the pane, and opens that switch", async () => {
  const { user, globe, switched } = await renderGlobe(undefined);

  await user.click(globe);

  expect(toasts()).toEqual([
    {
      kind: 'info',
      title: expect.stringMatching(/^Cake can't use this (Mac|computer)'s browser pane yet\.$/),
      action: { label: 'Open Settings', onPress: expect.any(Function) },
    },
  ]);

  await act(async () => toasts()[0]?.action?.onPress());
  expect(switched).toEqual([[MAC, '/settings/browser?setting=linkedBrowserPane']]);
});

test("another instance's globe opens the pane once this computer lends it, and shows a refusal's reason", async () => {
  const refusal =
    "The other computer doesn't let linked instances use its browser pane yet. Turn that on in its Settings, Browser.";

  const opened: string[] = [];

  const { user, globe } = await renderGlobe('https://mac.example.test', async (request) => {
    if (!new URL(request.url).pathname.endsWith('/open-browser')) return undefined;

    opened.push(request.method);

    return Response.json({ error: refusal }, { status: 403 });
  });

  await user.click(globe);

  await waitFor(() =>
    expect(toasts()).toEqual([
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't open the browser",
        detail: refusal,
      }),
    ]),
  );
  expect(opened).toEqual(['POST']);
});
