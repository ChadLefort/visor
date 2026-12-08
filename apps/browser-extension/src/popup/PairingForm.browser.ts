import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Page } from '@playwright/test';
import {
  buildLoadedExtension,
  pressAction,
} from '@visor/browser-extension/loaded-extension.fixture';
import { encodeExtensionCode } from '@visor/shared/browser/browser-extension';
import { expect, test as base } from '@visor/testing/browser/browser.fixture';

const SOURCE = '<!doctype html><title>Pairing source</title><h1>Pairing source</h1>';

const pairingBackend = () => {
  const state = { redeems: 0 };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request): Response => {
      const url = new URL(request.url);
      const origin = server.url.origin;

      if (url.pathname === '/source') {
        return new Response(SOURCE, { headers: { 'content-type': 'text/html' } });
      }

      if (url.pathname.endsWith('/redeem')) {
        state.redeems++;

        return Response.json({ id: crypto.randomUUID(), origin, token: 'p'.repeat(43) });
      }

      if (url.pathname.endsWith('/instances')) {
        return Response.json({
          instances: [{ name: 'Fixture Visor', url: origin, availability: 'available' }],
        });
      }

      if (url.pathname.endsWith('/conversations')) {
        return Response.json({ conversations: [] });
      }

      return new Response(null, { status: 404 });
    },
  });

  const code = encodeExtensionCode({ origin: server.url.origin, claim: 'c'.repeat(43) });

  return { server, state, code };
};

type Backend = ReturnType<typeof pairingBackend>;

const test = base.extend<
  { grantLoopback: boolean; backend: Backend; source: Page; openPopup: () => Promise<Page> },
  { pairingExtensions: { shipped: string; granted: string } }
>({
  pairingExtensions: [
    async ({}, use) => {
      const root = await mkdtemp(join(tmpdir(), 'visor-pairing-extension-'));
      const directories = { shipped: join(root, 'shipped'), granted: join(root, 'granted') };

      try {
        await Promise.all([
          buildLoadedExtension(directories.shipped, false),
          buildLoadedExtension(directories.granted, true),
        ]);
        await use(directories);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  grantLoopback: [false, { option: true }],
  extension: async ({ pairingExtensions, grantLoopback }, use) =>
    use(grantLoopback ? pairingExtensions.granted : pairingExtensions.shipped),
  backend: async ({}, use) => {
    const backend = pairingBackend();

    try {
      await use(backend);
    } finally {
      await backend.server.stop(true);
    }
  },
  source: async ({ context, backend }, use) => {
    const source = await context.newPage();

    await source.goto(new URL('/source', backend.server.url).href);
    await use(source);
  },
  openPopup: async ({ context, source }, use) => {
    await use(async () => {
      const popup = await pressAction(context, source);

      await expect(popup.getByLabel('Connection code')).toBeVisible();

      return popup;
    });
  },
});

// oxlint-disable-next-line visor/comments -- Chrome's permission prompt can't be automated
// Stands in for Chrome's prompt, which can't be clicked in automation. It closes the popup as the
// real prompt does, leaving the request unanswered.
const promptClosesPopup = (popup: Page) =>
  popup.evaluate(() => {
    Object.defineProperty(chrome.permissions, 'request', {
      configurable: true,
      value: () => {
        setTimeout(() => window.close());

        return new Promise(() => {});
      },
    });
  });

const draft = (popup: Page) =>
  popup.evaluate(() => chrome.storage.session.get('visor-pairing-draft'));

const paired = (popup: Page) => expect(popup.getByText('Paired with Fixture Visor')).toBeVisible();

test.describe('as it ships, without host access', () => {
  test('the prompt closing the popup keeps the code for the next opening', async ({
    backend,
    openPopup,
  }) => {
    const first = await openPopup();
    const allow = first.getByRole('button', { name: 'Allow access to 127.0.0.1' });

    await expect(first.getByRole('button', { name: 'Connect' })).toBeDisabled();
    await first.getByLabel('Connection code').fill(backend.code);
    await expect(allow).toBeEnabled();
    await promptClosesPopup(first);

    const closed = first.waitForEvent('close');

    await allow.click();
    await closed;

    const reopened = await openPopup();

    await expect(reopened.getByLabel('Connection code')).toHaveValue(backend.code);
    expect(backend.state.redeems).toBe(0);
  });
});

test.describe('with loopback access granted', () => {
  test.use({ grantLoopback: true });

  test('skips the access step, keeps the code across a close and pairs', async ({
    backend,
    openPopup,
  }) => {
    const first = await openPopup();

    await first.getByLabel('Connection code').fill(backend.code);
    await expect(first.getByRole('button', { name: 'Connect' })).toBeEnabled();
    await expect
      .poll(() => draft(first))
      .toEqual({
        'visor-pairing-draft': { code: backend.code, error: null },
      });
    await first.close();

    const reopened = await openPopup();

    await expect(reopened.getByLabel('Connection code')).toHaveValue(backend.code);
    await reopened.getByRole('button', { name: 'Connect' }).click();
    await paired(reopened);
    expect(await draft(reopened)).toEqual({});
    expect(backend.state.redeems).toBe(1);
  });
});
