import { expect, test } from 'bun:test';

import {
  EXTENSION_DELIVERY_ERRORS,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser/browser-extension';
import {
  CONTROL_RESULT_BYTES,
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser/browser-extension-control';
import { LINK_INSTANCE_HEADER } from '@visor/shared/link/link';

import { extensionRequest } from './browser-extension';
import { linkedState as fixture, LOCAL, REMOTE } from './link-state.fixture';

const captureRequest = {
  authorization: crypto.randomUUID(),
  capture: {
    id: crypto.randomUUID(),
    key: 'conversation',
    pick: {
      kind: 'view' as const,
      url: 'https://fixture.test/',
      title: 'Fixture',
      image: 'iVBORw0KGgoAAAAAAAAA',
      size: { width: 800, height: 600 },
    },
  },
};

test('only current linked members receive requests, with link credentials and redirects disabled', async () => {
  const f = fixture();

  for (const origin of [
    LOCAL,
    'https://unlinked.example',
    'https://remote.example:9443',
    'http://127.0.0.1:3141',
    'https://remote.example/path',
  ]) {
    await expect(
      extensionRequest(f.state, origin, LINK_EXTENSION_CONVERSATIONS, {}),
    ).rejects.toThrow('currently linked');
  }

  expect(f.requests).toEqual([]);
  expect(await extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {})).toEqual({
    conversations: [],
  });
  expect(f.requests[0]).toMatchObject({
    url: `${REMOTE}${LINK_EXTENSION_CONVERSATIONS}`,
    init: {
      redirect: 'error',
      method: 'POST',
      headers: { [LINK_INSTANCE_HEADER]: LOCAL },
    },
  });
  expect(new Headers(f.requests[0]?.init?.headers).get('cookie')).toBeNull();
  expect(new Headers(f.requests[0]?.init?.headers).get('origin')).toBeNull();
});

test('control forwarding permits only the fixed protocol paths and bounds image replies', async () => {
  const f = fixture();

  await expect(
    Reflect.apply(extensionRequest, undefined, [f.state, REMOTE, '/api/secrets', {}]),
  ).rejects.toThrow('Unknown extension operation');
  expect(f.requests).toHaveLength(0);
  f.response.value = () => Response.json({ grants: [] });
  expect(
    await extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONTROL_LIST, { key: 'current' }),
  ).toEqual({ grants: [] });
  f.response.value = () =>
    Response.json({
      type: 'image',
      mimeType: 'image/png',
      data: 'iVBORw0KGgoA' + 'A'.repeat(1_100_000),
    });
  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONTROL_EXECUTE, {
      key: 'current',
      grantId: crypto.randomUUID(),
      action: { type: 'screenshot' },
    }),
  ).resolves.toHaveProperty('type', 'image');
  f.response.value = () => Response.json({ data: 'x'.repeat(CONTROL_RESULT_BYTES) });
  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONTROL_EXECUTE, {
      key: 'current',
      grantId: crypto.randomUUID(),
      action: { type: 'screenshot' },
    }),
  ).rejects.toThrow();
});

test('removal while a linked request is in flight prevents accepting its response', async () => {
  const f = fixture();

  f.response.before = () => {
    if (f.state.config) f.state.config.group.members = [];
  };
  await expect(extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {})).rejects.toThrow(
    'changed',
  );
});

test('linked delivery errors preserve only allowlisted messages at their intended status', async () => {
  const f = fixture();
  const SECRET = crypto.randomUUID();

  for (const [status, deliveryCode, code] of [
    [409, 'full', 'stale'],
    [503, 'receiverMissing', 'unavailable'],
    [503, 'receiverClosed', 'unavailable'],
  ] as const) {
    f.response.value = () =>
      Response.json({ error: EXTENSION_DELIVERY_ERRORS[deliveryCode] }, { status });
    await expect(
      extensionRequest(f.state, REMOTE, LINK_EXTENSION_CAPTURE, captureRequest),
    ).rejects.toMatchObject({ code, message: EXTENSION_DELIVERY_ERRORS[deliveryCode] });
  }

  for (const [status, value] of [
    [409, { error: `Private key ${SECRET}` }],
    [503, { error: `${EXTENSION_DELIVERY_ERRORS.receiverMissing} ${SECRET}` }],
    [409, { code: 'full', token: SECRET }],
    [503, { code: 'full' }],
    [409, { code: 'receiverMissing' }],
    [401, { code: 'full' }],
    [503, { error: 'x'.repeat(4096) }],
  ] as const) {
    f.response.value = () => Response.json(value, { status });
    await expect(
      extensionRequest(f.state, REMOTE, LINK_EXTENSION_CAPTURE, captureRequest),
    ).rejects.toMatchObject({
      code: 'unavailable',
      message:
        'The linked Visor could not complete the extension request. Open its desktop window and try again.',
    });
  }

  f.response.value = () =>
    new Response(JSON.stringify({ code: 'receiverMissing' }), {
      status: 503,
      headers: { 'content-type': 'text/plain' },
    });
  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CAPTURE, captureRequest),
  ).rejects.toThrow('could not complete');
  f.response.value = () =>
    new Response('not JSON', { status: 503, headers: { 'content-type': 'application/json' } });
  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CAPTURE, captureRequest),
  ).rejects.toThrow('could not complete');
});

test('linked response bodies are bounded and unsuccessful responses cannot be treated as data', async () => {
  const f = fixture();

  f.response.value = () => Response.json({ oversized: 'x'.repeat(1_048_576) });
  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {}),
  ).rejects.toThrow();
  f.response.value = () =>
    Response.json({ token: 'must not become an error message' }, { status: 401 });
  await expect(extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {})).rejects.toThrow(
    'could not complete',
  );
});

test('only control operations accept a typed pre-dispatch refusal', async () => {
  const f = fixture();

  f.response.value = () => Response.json({ code: 'controlRefused' }, { status: 503 });
  await expect(
    extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONTROL_EXECUTE, {
      key: 'conversation',
      grantId: crypto.randomUUID(),
      action: { type: 'click', node: 'current' },
    }),
  ).rejects.toMatchObject({
    name: 'RequestError',
    message: 'Connected tab access was refused. Choose an approved tab.',
  });
  await expect(extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {})).rejects.toThrow(
    'could not complete',
  );
});

test.each([LINK_EXTENSION_CONVERSATIONS, LINK_EXTENSION_CONTROL_LIST])(
  'linked response validation rejects malformed %s data at the transport boundary',
  async (path) => {
    const f = fixture();

    f.response.value = () => Response.json({ grants: 'invalid' });

    if (path === LINK_EXTENSION_CONVERSATIONS) {
      await expect(extensionRequest(f.state, REMOTE, path, {})).rejects.toThrow();
    } else {
      await expect(
        extensionRequest(f.state, REMOTE, path, { key: 'conversation' }),
      ).rejects.toThrow();
    }
  },
);

const failing = (error: unknown) =>
  fixture(() => {
    throw error;
  });

const conversations = (f: ReturnType<typeof fixture>, signal?: AbortSignal) =>
  extensionRequest(f.state, REMOTE, LINK_EXTENSION_CONVERSATIONS, {}, signal);

test('a certificate the link does not trust is named', async () => {
  const certificate = Object.assign(new Error('self signed'), {
    code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
  });

  await expect(conversations(failing(certificate))).rejects.toThrow(
    "certificate isn't one this instance trusts",
  );
});

test('a request that gets no answer, or that the caller aborted, reads as not answering', async () => {
  const unanswered = 'The linked Visor is not answering. Open its desktop window and try again.';

  await expect(conversations(failing(new TypeError('fetch failed')))).rejects.toThrow(unanswered);

  const controller = new AbortController();
  const f = failing(new TypeError('fetch failed'));

  f.response.before = () => controller.abort(new Error('caller went away'));
  await expect(conversations(f, controller.signal)).rejects.toThrow(unanswered);
});
