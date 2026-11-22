/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastQueue, toastViews } from '@visor/ui/toast';
import { useState } from 'react';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { useRunSpace, useSidePanes } from './layout';

afterEach(() => toastQueue.clear());

// A run whose workspace can go, as it does when the run falls back to its skeleton or an error.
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
  const { user } = await renderComponent(<Run />);

  expect(screen.getByRole('status').textContent).toBe('held');

  await user.click(screen.getByRole('button', { name: 'Toggle' }));

  expect(screen.getByRole('status').textContent).toBe('none');

  await user.click(screen.getByRole('button', { name: 'Toggle' }));

  expect(screen.getByRole('status').textContent).toBe('held');
});

// The globe in a chat's toolbar, on another instance's page in this computer's window.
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

const renderGlobe = async (
  paneHost: string | undefined,
  handleRequest?: (request: Request) => Promise<Response | undefined>,
) => {
  if (!customElements.get('electrobun-webview'))
    customElements.define('electrobun-webview', class extends HTMLElement {});

  const page = await renderWebComponent(<Globe />, {
    desktop: fakeDesktopBridge({
      instances: [{ name: 'Mac', url: 'http://127.0.0.1:3141' }],
      paneHost: async () => paneHost,
    }),
    handleRequest,
  });

  // The host's answer lands.
  await act(async () => {});

  return { ...page, globe: screen.getByRole('button', { name: 'Open browser' }) };
};

test("another instance's globe says where to lend the pane when this computer doesn't", async () => {
  const { user, globe } = await renderGlobe(undefined);

  await user.click(globe);

  expect(toasts()).toEqual([
    {
      kind: 'info',
      title: expect.stringMatching(
        /^Turn on Let linked instances use this (Mac|computer)'s browser pane in this (Mac|computer)'s Settings$/,
      ),
      action: { label: 'Open Settings', onPress: expect.any(Function) },
    },
  ]);
});

test("another instance's globe opens the pane once this computer lends it, and shows a refusal's reason", async () => {
  const refusal =
    "Turn on Let linked instances use this Mac's browser pane in that computer's Settings.";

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
