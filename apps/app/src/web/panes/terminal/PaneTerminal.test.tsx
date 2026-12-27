/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import '~/web/terminal/ghostty.fixture';
import { paneWindow } from '../window/pane-window';
import { splitTabs } from '../window/split.fixture';
import { PaneTerminal } from './PaneTerminal';

// oxlint-disable-next-line visor/comments -- happy-dom has no font loading
Object.assign(document, { fonts: { load: async () => [] } });

const terminal = { kind: 'terminal', shell: 'pane-1111111111111111', folder: '/repo' } as const;

it('a terminal whose shell went with a restart asks for something else', async () => {
  splitTabs('shell');
  paneWindow.setState(({ split }) => ({
    split: split && { ...split, contents: { shell: terminal } },
  }));

  await renderWebComponent(<PaneTerminal id="shell" content={terminal} />, {
    handleRequest: async (request) =>
      new URL(request.url).pathname === '/api/terminals/panes'
        ? Response.json({ shells: [] })
        : Response.json({ error: 'Unknown terminal.' }, { status: 400 }),
  });

  await waitFor(() =>
    expect(paneWindow.getState().split?.contents.shell).toEqual({
      kind: 'empty',
      reason: 'That terminal has closed.',
    }),
  );
});
