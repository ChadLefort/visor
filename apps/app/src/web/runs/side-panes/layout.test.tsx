/** @vitest-environment happy-dom */
import { expect, spyOn, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PaneContext } from '~/web/panes/window/pane-window';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useRunSpace, useSidePanes } from './layout';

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

const Offered = () => {
  const { offersBrowser } = useSidePanes({
    ticketKey: 'PROJ-1',
    isMobile: false,
    workspace: null,
    width: 0,
  });

  return <output>{offersBrowser ? 'offered' : 'none'}</output>;
};

test("the browser pane is offered on this instance's own page, and not on another's in its window", async () => {
  if (!customElements.get('electrobun-webview')) {
    customElements.define('electrobun-webview', class extends HTMLElement {});
  }

  const own = await renderWebComponent(<Offered />, {
    desktop: fakeDesktopBridge({ restartBackend: () => {} }),
  });

  expect(screen.getByRole('status').textContent).toBe('offered');
  own.unmount();

  await renderWebComponent(<Offered />, { desktop: fakeDesktopBridge() });

  expect(screen.getByRole('status').textContent).toBe('none');
});
