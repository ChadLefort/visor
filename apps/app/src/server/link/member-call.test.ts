import { expect, spyOn, test } from 'bun:test';

import {
  EXTENSION_DELIVERY_ERRORS,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser-extension';
import { PANE_OPERATIONS } from '@visor/shared/browser-pane-relay';

import { extensionRequest } from './browser-extension';
import { linkedState, REMOTE } from './link-state.fixture';
import { paneRequest } from './pane';

const captureRequest = {
  authorization: crypto.randomUUID(),
  capture: {
    id: crypto.randomUUID(),
    key: 'conversation',
    receiverId: crypto.randomUUID(),
    pick: {
      kind: 'view' as const,
      url: 'https://fixture.test/',
      title: 'Fixture',
      image: 'iVBORw0KGgoAAAAAAAAA',
      size: { width: 800, height: 600 },
    },
  },
};

const failing = (error: unknown) =>
  linkedState(() => {
    throw error;
  });

const certificate = Object.assign(new Error('self signed'), {
  code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
});

// A JSON body padded past 1024 bytes but under 4096, which only one cap lets through.
const padded = (value: unknown, status: number) =>
  new Response(`${JSON.stringify(value)}${' '.repeat(2000)}`, {
    status,
    headers: { 'content-type': 'application/json' },
  });

const pane = (f: ReturnType<typeof linkedState>, signal?: AbortSignal) =>
  paneRequest(f.state, REMOTE, 'list', { conversation: '7' }, signal);

const extension = (f: ReturnType<typeof linkedState>, signal?: AbortSignal) =>
  extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {}, signal);

const aborted = (error: unknown) => {
  const controller = new AbortController();
  const f = failing(error);

  f.response.before = () => controller.abort(new Error('caller went away'));

  return { f, signal: controller.signal };
};

test('a certificate the link does not trust is named by both callers', async () => {
  await expect(pane(failing(certificate))).rejects.toThrow(
    "certificate isn't one this instance trusts",
  );
  await expect(extension(failing(certificate))).rejects.toThrow(
    "certificate isn't one this instance trusts",
  );
});

test('a post that gets no answer says so in each caller’s words', async () => {
  await expect(pane(failing(new TypeError('fetch failed')))).rejects.toThrow(
    'The computer with the browser pane isn’t answering. Check that its Visor is running.',
  );
  await expect(extension(failing(new TypeError('fetch failed')))).rejects.toThrow(
    'The linked Visor is not answering. Open its desktop window and try again.',
  );
});

test('a pane call the caller aborted ends with its reason, even past a certificate failure', async () => {
  for (const error of [new TypeError('fetch failed'), certificate]) {
    const { f, signal } = aborted(error);

    await expect(pane(f, signal)).rejects.toThrow('caller went away');
  }
});

test('an extension call the caller aborted still reads as not answering', async () => {
  const { f, signal } = aborted(new TypeError('fetch failed'));

  await expect(extension(f, signal)).rejects.toThrow('The linked Visor is not answering.');
});

test('a pane refusal past 1024 bytes is a plain failure, while the extension reads one up to 4096', async () => {
  await expect(pane(linkedState(() => padded({ code: 'off' }, 403)))).rejects.toMatchObject({
    refusal: { code: 'failed' },
  });

  const f = linkedState(() => padded({ error: EXTENSION_DELIVERY_ERRORS.receiverMissing }, 503));

  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CAPTURE, captureRequest),
  ).rejects.toMatchObject({ message: EXTENSION_DELIVERY_ERRORS.receiverMissing });
});

test("the pane call waits 3 seconds past its operation's deadline, the extension call 12 seconds", async () => {
  const timeout = spyOn(AbortSignal, 'timeout');

  await pane(linkedState(() => Response.json({ pages: [] })));
  expect(timeout).toHaveBeenCalledWith(PANE_OPERATIONS.list.deadlineMs + 3000);

  timeout.mockClear();
  await extension(linkedState());
  expect(timeout).toHaveBeenCalledWith(12_000);
  timeout.mockRestore();
});
