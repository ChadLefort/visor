// In Playwright's Chromium: first-run pairing in the real extension's popup, against a fixture backend.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Page } from '@playwright/test';
import {
  buildLoadedExtension,
  pressAction,
} from '@visor/browser-extension/loaded-extension.fixture';
import { encodeExtensionCode } from '@visor/shared/browser-extension';
import { expect, test as base } from '@visor/testing/browser.fixture';

const SOURCE = '<!doctype html><title>Pairing source</title><h1>Pairing source</h1>';

/** A Visor backend's extension routes, as pairing reaches them, which also serves `/source`. */
const pairingBackend = () => {
  const state = { reject: false, redeems: 0 };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request): Response => {
      const url = new URL(request.url);
      const origin = server.url.origin;

      if (url.pathname === '/source')
        return new Response(SOURCE, { headers: { 'content-type': 'text/html' } });

      if (url.pathname.endsWith('/redeem')) {
        state.redeems++;

        return state.reject
          ? new Response(null, { status: 400 })
          : Response.json({ id: crypto.randomUUID(), origin, token: 'p'.repeat(43) });
      }

      if (url.pathname.endsWith('/instances'))
        return Response.json({
          instances: [{ name: 'Fixture Visor', url: origin, availability: 'available' }],
        });

      if (url.pathname.endsWith('/conversations'))
        return Response.json({ conversations: [], receivers: [] });

      return new Response(null, { status: 404 });
    },
  });

  const code = encodeExtensionCode({ origin: server.url.origin, claim: 'c'.repeat(43) });

  return { server, state, code };
};

type Backend = ReturnType<typeof pairingBackend>;

/**
 * The real extension built as it ships, or with loopback pregranted (`grantLoopback`), since
 * Chromium's own host access prompt can't be answered in automation. `backend` is a fixture Visor
 * and `source` a tab on it, which `openPopup` presses the toolbar button on.
 */
const test = base.extend<
  { grantLoopback: boolean; backend: Backend; source: Page; openPopup: () => Promise<Page> },
  { pairingExtensions: { shipped: string; granted: string } }
>({
  pairingExtensions: [
    async ({}, use) => {
      const root = await mkdtemp(join(tmpdir(), 'visor-pairing-extension-'));
      const folders = { shipped: join(root, 'shipped'), granted: join(root, 'granted') };

      try {
        await Promise.all([
          buildLoadedExtension(folders.shipped, false),
          buildLoadedExtension(folders.granted, true),
        ]);
        await use(folders);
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

// Stands in for Chrome's prompt, which can't be clicked in automation. `close` closes the popup as
// the real prompt does, leaving the request unanswered.
const answerPrompt = (popup: Page, answer: 'close' | 'deny') =>
  popup.evaluate((answer) => {
    Object.defineProperty(chrome.permissions, 'request', {
      configurable: true,
      value: ({ origins }: { origins: string[] }) => {
        Reflect.set(window, 'asked', origins);

        if (answer === 'deny') return Promise.resolve(false);

        setTimeout(() => window.close());

        return new Promise(() => {});
      },
    });
  }, answer);

const draft = (popup: Page) =>
  popup.evaluate(() => chrome.storage.session.get('visor-pairing-draft'));

const paired = (popup: Page) => expect(popup.getByText('Paired with Fixture Visor')).toBeVisible();

test.describe('as it ships, without host access', () => {
  test('the prompt closing the popup keeps the code, and a denial says so', async ({
    backend,
    openPopup,
  }) => {
    const first = await openPopup();
    const allow = first.getByRole('button', { name: 'Allow access to 127.0.0.1' });

    await expect(first.getByRole('button', { name: 'Connect' })).toBeDisabled();
    await first.getByLabel('Connection code').fill(backend.code);
    await expect(allow).toBeEnabled();
    await answerPrompt(first, 'close');

    const closed = first.waitForEvent('close');

    await allow.click();
    await closed;

    const reopened = await openPopup();

    await expect(reopened.getByLabel('Connection code')).toHaveValue(backend.code);
    await answerPrompt(reopened, 'deny');
    await reopened.getByRole('button', { name: 'Allow access to 127.0.0.1' }).click();
    await expect(reopened.getByRole('alert')).toContainText(
      'Chrome didn’t allow access to 127.0.0.1.',
    );
    expect(await reopened.evaluate(() => Reflect.get(window, 'asked'))).toEqual([
      'http://127.0.0.1/*',
    ]);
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

  test('a rejected code stays with the reason, and Connect tries again', async ({
    backend,
    openPopup,
  }) => {
    const popup = await openPopup();

    backend.state.reject = true;
    await popup.getByLabel('Connection code').fill(backend.code);
    await popup.getByRole('button', { name: 'Connect' }).click();
    await expect(popup.getByRole('alert')).toContainText(
      'The connection code is invalid, expired or already used.',
    );
    await expect(popup.getByLabel('Connection code')).toHaveValue(backend.code);

    backend.state.reject = false;
    await popup.getByRole('button', { name: 'Connect' }).click();
    await paired(popup);
  });

  test('Visor not running says so', async ({ openPopup }) => {
    const stopped = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
    const code = encodeExtensionCode({ origin: stopped.url.origin, claim: 'c'.repeat(43) });

    await stopped.stop(true);

    const popup = await openPopup();

    await popup.getByLabel('Connection code').fill(code);
    await popup.getByRole('button', { name: 'Connect' }).click();
    await expect(popup.getByRole('alert')).toContainText('Cannot reach Visor.');
  });
});
