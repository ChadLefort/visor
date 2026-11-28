import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { buildExtension } from '@visor/browser-extension/build';
import { encodeExtensionCode } from '@visor/shared/browser-extension';
import { expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';

import type { ConnectionState } from '../popup-protocol';
import type { Binding } from '../protocol';

export const PAIRING = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  origin: 'http://127.0.0.1:3141',
  name: 'Mac Studio',
};

export const CODE = encodeExtensionCode({ origin: PAIRING.origin, claim: 'a'.repeat(43) });

export const CROWDED_TITLES = [
  'Where should we start investigating the dashboard and the conversations that are no longer appearing?',
  'Standup',
  'I want to test out the review features in this application. Can you proceed to the review screen and check the comments?',
  'Let’s go ahead and start looking at this ticket and exploring potential ways that we could simplify the workflow.',
  'PROJ-5311 I want to get started working on this project for the dashboard update.',
  'Can you figure out why one of the conversations is missing after the desktop reconnects?',
  'ConversationWithoutAnySpaces'.repeat(8),
  '',
  'Investigate the pending workspace changes before opening the next pull request.',
  'Last conversation: verify that this entire row stays reachable when the list is scrolled to the bottom.',
];

export const BINDING: Binding = {
  tabId: 7,
  sourceOrigin: 'https://source.example',
  pairingId: PAIRING.id,
  receiverId: '550e8400-e29b-41d4-a716-446655440001',
  origin: PAIRING.origin,
  key: 'fixture-conversation',
  title: 'Fixture conversation',
};

const DISCONNECTED: ConnectionState = {
  control: { enabled: false, status: 'off', error: null },
  binding: null,
  picking: false,
  error: null,
};

type PopupOptions = {
  receivers?: { id: string; name: string }[];
  denied?: boolean;
  malformed?: boolean;
  paired?: boolean;
  connected?: boolean;
  sourceUrl?: string;
  captureError?: boolean;
  forgetError?: boolean;
  pairStatusError?: boolean;
  deferPermission?: boolean;
  conversations?: string[];
  instanceName?: string;
  offline?: boolean;
  pending?: boolean;
  deferCapture?: boolean;
};

// The page's `chrome` before its own scripts run: the worker's replies as `options` call for, with
// what the popup asked recorded on `window.fixture`.
const fakeChrome = (options: PopupOptions) => `
  const binding = ${JSON.stringify(BINDING)};
  const options = ${JSON.stringify(options)};
  const desktop = { ...${JSON.stringify(PAIRING)}, name: options.instanceName || ${JSON.stringify(PAIRING.name)} };
  const fixture = window.fixture = { commands: [], permissions: [], closed: false, removed: [], changed: [], receivers: options.receivers || [{ id: binding.receiverId, name: 'Desktop' }] };
  let pairing = options.paired || options.connected ? desktop : null;
  const disconnected = ${JSON.stringify(DISCONNECTED)};
  let state = { ...disconnected, binding: options.connected ? binding : null };
  window.close = () => { fixture.closed = true; };
  Object.assign(window.chrome, {
    permissions: { contains: async () => false, request: (permission) => {
      fixture.permissions.push({ ...permission, gesture: navigator.userActivation.isActive });
      return options.deferPermission ? new Promise(resolve => { fixture.grant = resolve; }) : Promise.resolve(!options.denied);
    } },
    tabs: {
      query: async () => [{ id: 7, url: options.sourceUrl || 'https://source.example/page' }],
      onRemoved: { addListener: (fn) => fixture.removed.push(fn), removeListener: (fn) => { fixture.removed = fixture.removed.filter(item => item !== fn); } },
      onUpdated: { addListener: (fn) => fixture.changed.push(fn), removeListener: (fn) => { fixture.changed = fixture.changed.filter(item => item !== fn); } }
    },
    runtime: { sendMessage: async (command) => {
      fixture.commands.push(command);
      if (options.malformed) return { ok: true, unexpected: true };
      if (command.action === 'pair-status') return options.pairStatusError && pairing ? { ok: false, error: 'Visor host access was removed. Connect the extension again.' } : { ok: true, pairing };
      if (command.action === 'pair-draft') return { ok: true, draft: null, connecting: false };
      if (command.action === 'save-draft') return { ok: true, draft: command.code ? { code: command.code, error: null } : null, connecting: false };
      if (command.action === 'pair') { pairing = desktop; return { ok: true, pairing }; }
      if (command.action === 'forget') { pairing = null; state = { ...disconnected }; return options.forgetError ? { ok: false, error: 'Disconnected here, but Visor couldn’t revoke access. Revoke it in Settings › Browser extension.' } : { ok: true, pairing }; }
      if (command.action === 'instances' && options.offline) return { ok: false, error: 'Visor is offline. Keep the desktop app running and refresh.' };
      if (command.action === 'instances') return { ok: true, instances: [
        { name: desktop.name, url: desktop.origin, color: '#000000', icon: 'apple', availability: 'available' },
        { name: 'Tower', url: 'https://tower.example', color: '#e95420', icon: 'ubuntu', availability: 'available' },
        { name: 'Offline laptop', url: 'https://offline.example', color: '#569cd6', icon: 'laptop', availability: 'unavailable' },
        { name: 'iMac', url: 'https://unchecked.example', color: '#000000', icon: 'apple', availability: 'unknown' }
      ] };
      if (command.action === 'discover') {
        const titles = options.conversations || [command.origin === desktop.origin ? binding.title : command.origin === 'https://tower.example' ? 'Tower conversation' : 'iMac conversation'];
        const reply = { ok: true, receivers: fixture.receivers, conversations: titles.map((title, index) => ({ origin: command.origin, key: index === 0 ? binding.key : 'conversation-' + index, title })) };
        if (options.pending || fixture.holdDiscovery) return new Promise(resolve => { fixture.finishDiscovery = () => resolve(reply); });
        return reply;
      }
      if (command.action === 'capture' && options.captureError) return { ok: false, error: 'Open this instance in the Visor desktop app before capturing.' };
      if (command.action === 'capture' && options.deferCapture) return new Promise(resolve => { fixture.finishCapture = () => resolve({ ok: true, state }); });
      if (command.action === 'connect') state = { ...state, binding: { ...binding, origin: command.origin, key: command.key, receiverId: command.receiverId } };
      if (command.action === 'disconnect') state = { ...disconnected };
      if (command.action === 'set-control') {
        state = { ...state, control: { enabled: command.enabled, status: command.enabled ? 'ready' : 'off', error: null } };
        return { ok: true, state };
      }
      if (command.action === 'pick') state = { ...state, picking: true };
      return { ok: true, state };
    } }
  });
`;

/** The popup's size as Chrome shows it, at a Retina display's scale. */
export const POPUP_VIEW = { viewport: { width: 400, height: 600 }, deviceScaleFactor: 2 };

/**
 * The browser test for the extension's popup, built as it ships and served at `/popup/`, with a
 * fake `chrome` for the worker it talks to. `openPopup` opens it and waits for its first view. The
 * page records what it sent on `window.fixture`, and a test resolves what it deferred there.
 */
export const test = base.extend<
  { openPopup: (options?: PopupOptions) => Promise<void> },
  { popupBuild: string }
>({
  popupBuild: [
    async ({}, use) => {
      const directory = await mkdtemp(join(tmpdir(), 'visor-popup-build-'));

      try {
        await buildExtension(directory);
        await use(directory);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    { scope: 'worker' },
  ],
  openPopup: async ({ page, popupBuild }, use) => {
    await use(async (options = {}) => {
      await fakeBackend(
        page,
        async (request) => {
          const file = Bun.file(join(popupBuild, basename(new URL(request.url).pathname)));

          return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
        },
        '**/popup/**',
      );
      await page.addInitScript({ content: fakeChrome(options) });
      await page.goto('/popup/popup.html');
      await expect(
        page.locator('input[name=code], .desktop-connection, [role=alert]').first(),
      ).toBeAttached();
    });
  },
});

export { expect };
