/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { available } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { DashboardSearchSchema } from '~/web/router/search';
import { closeSideChat } from '~/web/side-chats/side-chat';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { QuietSource, sideChatsBackend, SideChatsFixture } from './SideChats.fixture';

// Space a s, which needs trusted keys, stays in SideChats.browser.ts.

const streams = Object.getOwnPropertyDescriptor(globalThis, 'EventSource');

beforeEach(() => {
  Object.assign(globalThis, { EventSource: QuietSource });
});

// The side chat's store is a plain module one, so each test closes it.
afterEach(() => {
  closeSideChat();

  if (streams) Object.defineProperty(globalThis, 'EventSource', streams);
  else Reflect.deleteProperty(globalThis, 'EventSource');
});

it('a closed side chat comes back beside the code from the toolbar', async () => {
  const backend = sideChatsBackend();

  const { user, aria } = await renderWebComponent(
    <ContextMenuProvider>
      <SideChatsFixture />
    </ContextMenuProvider>,
    {
      dashboard: null,
      queryClient: backend.client,
      validateSearch: DashboardSearchSchema,
      handleRequest: backend.handleRequest,
    },
  );

  const button = () => screen.queryByRole('button', { name: 'Side chats' });
  const drawer = () => document.querySelector('.side-chat [role="dialog"]')?.textContent ?? '';
  const opens = (text: string) => waitFor(() => expect(drawer()).toContain(text));

  const close = async () => {
    await user.click(screen.getByRole('button', { name: 'Close side chat' }));
    await waitFor(() => expect(document.querySelector('.side-chat')).toBeNull());
  };

  // Archived chats and other folders' don't count, so there's no button and no command.
  expect(button()).toBeNull();
  expect(available().map(({ label }) => label)).not.toContain('Reopen side chat');

  await act(backend.startFromCode);
  await opens('Answering why so slow?');
  await close();
  expect(available().map(({ label }) => label)).toContain('Reopen side chat');

  // One chat opens straight away.
  await user.click(await screen.findByRole('button', { name: 'Side chats' }));
  await opens('Answering why so slow?');
  await close();

  // Several make a menu, newest first.
  act(backend.addOlderChat);
  await waitFor(() => expect(button()?.getAttribute('aria-haspopup')).not.toBeNull());

  const menu = aria.createTester('Menu', {
    root: screen.getByRole('button', { name: 'Side chats' }),
    interactionType: 'mouse',
  });

  await menu.open();

  const [newest, older] = menu.getOptions();

  expect(newest?.textContent).toStartWith('why so slow?');
  expect(older?.textContent).toStartWith('an older question');

  await menu.toggleOptionSelection({ option: older as HTMLElement });
  await opens('Answering an older question');
});
