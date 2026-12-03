import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BrowserContext } from '@playwright/test';
import {
  buildLoadedExtension,
  pressAction,
} from '@visor/browser-extension/loaded-extension.fixture';
import { encodeExtensionCode } from '@visor/shared/browser/browser-extension';
import type { ExtensionControlAction } from '@visor/shared/browser/browser-extension-control';
import { expect, test as base } from '@visor/testing/browser/browser.fixture';

import { PopupResponseSchema } from '../popup-protocol';
import type { PopupRequest } from '../popup-protocol';
import { controlBackend } from './control-backend.fixture';

const openControl = async (
  context: BrowserContext,
  { server, receiverId, broker, submitted }: ReturnType<typeof controlBackend>,
) => {
  const source = await context.newPage();
  const sourceUrl = new URL('/source', server.url);

  sourceUrl.hostname = 'localhost';
  await source.goto(sourceUrl.href);

  const popup = await pressAction(context, source);

  const send = async (request: PopupRequest) =>
    PopupResponseSchema.parse(
      await popup.evaluate((message) => chrome.runtime.sendMessage(message), request),
    );

  await send({
    action: 'pair',
    code: encodeExtensionCode({ origin: server.url.origin, claim: 's'.repeat(43) }),
  });

  const tabs = await popup.evaluate(() =>
    chrome.tabs.query({ active: true, lastFocusedWindow: true }),
  );

  const tabId = tabs.find((tab) => tab.url?.startsWith(sourceUrl.origin))?.id;

  if (tabId === undefined) throw new Error('Fixture source tab missing');

  const connected = await send({
    action: 'connect',
    tabId,
    origin: server.url.origin,
    key: 'chat:fixture',
    receiverId,
  });

  if (!connected.ok) throw new Error(connected.error);

  const command = async (action: ExtensionControlAction) => (await broker.queue(action)).outcome;

  return { source, popup, tabId, send, command, broker, submitted };
};

export const test = base.extend<
  { control: Awaited<ReturnType<typeof openControl>> },
  { controlExtension: string }
>({
  controlExtension: [
    async ({}, use) => {
      const root = await mkdtemp(join(tmpdir(), 'visor-control-extension-'));

      try {
        await buildLoadedExtension(root, true);
        await use(root);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  extension: async ({ controlExtension }, use) => use(controlExtension),
  control: async ({ context }, use) => {
    const backend = controlBackend();

    try {
      await use(await openControl(context, backend));
    } finally {
      await backend.close();
    }
  },
});

export { expect };
