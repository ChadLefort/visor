import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage, UserEntry } from '@earendil-works/pi-durable';
import { IMAGE_REFS_HEADER, IMAGE_REFS_VALUE } from '@visor/shared/images/attachments';
import { MULTIPLEX_EVENTS } from '@visor/shared/streams/multiplex';
import {
  applyPatch,
  SnapshotPatchSchema,
  StreamSnapshotSchema,
} from '@visor/shared/streams/snapshot-patch';
import { eventually } from '@visor/testing/eventually.fixture';
import { createParser } from 'eventsource-parser';

import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';
import { AgentsDoc } from '~/server/workflow/subagents/documents';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const uint16 = (value: number, little = false) =>
  little ? [value & 0xff, (value >> 8) & 0xff] : [(value >> 8) & 0xff, value & 0xff];

const uint32 = (value: number, little = false) =>
  little
    ? [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff]
    : [(value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];

const ascii = (text: string) => [...Buffer.from(text, 'ascii')];

const makePng = (width: number, height: number) => {
  const ihdr = new Uint8Array([...uint32(width), ...uint32(height), 8, 2, 0, 0, 0]);

  const chunk = (type: string, body: Uint8Array) =>
    new Uint8Array([...uint32(body.length), ...ascii(type), ...body, 0, 0, 0, 0]);

  return Buffer.concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IEND', new Uint8Array()),
  ]);
};

const makeRotatedJpeg = (width: number, height: number, orientation: number) => {
  const tiff = new Uint8Array([
    0x49,
    0x49,
    ...uint16(0x2a, true),
    ...uint32(8, true),
    ...uint16(1, true),
    ...uint16(0x01_12, true),
    ...uint16(3, true),
    ...uint32(1, true),
    ...uint16(orientation, true),
    0,
    0,
    ...uint32(0, true),
  ]);

  const app1 = new Uint8Array([
    0xff,
    0xe1,
    ...uint16(2 + 6 + tiff.length),
    ...ascii('Exif'),
    0,
    0,
    ...tiff,
  ]);

  const sof0 = new Uint8Array([
    0xff,
    0xc0,
    ...uint16(11),
    8,
    ...uint16(height),
    ...uint16(width),
    1,
    1,
    0x11,
    0,
  ]);

  return Buffer.concat([new Uint8Array([0xff, 0xd8]), app1, sof0, new Uint8Array([0xff, 0xd9])]);
};

const PNG_BYTES = makePng(40, 20);
const PNG_BASE64 = PNG_BYTES.toString('base64');
const ROTATED_JPEG_BYTES = makeRotatedJpeg(64, 32, 6);
const ROTATED_JPEG_BASE64 = ROTATED_JPEG_BYTES.toString('base64');

const startFixture = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-image-refs-'));

  const config = loadConfig({
    VISOR_DATABASE: join(directory, 'state.sqlite'),
    JIRA_WORKSPACE: directory,
  });

  const owner = await createAuthFixture(config.origin);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(directory, { recursive: true, force: true });
  });

  const signedIn = await api.fetch(
    new Request(`${config.origin}/api/auth/sign-in`, {
      method: 'POST',
      headers: { Host: new URL(config.origin).host, Origin: config.origin },
      body: JSON.stringify(owner.credentials),
    }),
  );

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected a session cookie.');

  const request = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);

    headers.set('Host', new URL(config.origin).host);
    headers.set('Origin', config.origin);

    return api.fetch(new Request(`${config.origin}${path}`, { ...init, headers }));
  };

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Images fixture', description: '' });
  await app.jira.createTicket({ key: 'PROJ-2', summary: 'Other ticket', description: '' });

  const id = await app.conversations.conversationId('PROJ-1');

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);
  await (
    await app.harness.conversation(
      await app.conversations.conversationId('PROJ-2'),
      BACKGROUND_CONTEXT,
    )
  )?.waitForIdle(BACKGROUND_CONTEXT);

  return { app, request, cookie, id };
};

const pictureEntry = (
  text: string,
  timestamp: number,
  images: readonly { mimeType: 'image/png' | 'image/jpeg'; data: string }[],
) => ({
  model: [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text },
        ...images.map((image) => ({ type: 'image' as const, ...image })),
      ],
      timestamp,
    },
  ],
});

const readStream = (response: Response) => {
  const reader = response.body?.getReader();

  if (!reader) throw new Error('Missing stream body.');

  const state: {
    events: string[];
    patches: Record<string, unknown>[];
    value?: Record<string, unknown>;
  } = { events: [], patches: [] };

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => {
      if (event === 'snapshot') {
        const parsed = StreamSnapshotSchema.parse(JSON.parse(data));

        state.value = parsed.value;
        state.events.push('snapshot');
      } else if (event === 'patch' && state.value) {
        const patch = SnapshotPatchSchema.parse(JSON.parse(data));
        const next = applyPatch(state.value, patch, 'messages');

        if (!next) throw new Error('Failed to apply patch.');

        state.value = next;
        state.patches.push(patch);
        state.events.push('patch');
      }
    },
  });

  const decoder = new TextDecoder();

  const done = (async () => {
    try {
      while (true) {
        const chunk = await reader.read();

        if (chunk.done) break;

        parser.feed(decoder.decode(chunk.value, { stream: true }));
      }
    } catch {
      // Closed by reader.cancel().
    }
  })();

  return {
    state,
    close: async () => {
      await reader.cancel();
      await done;
    },
  };
};

test('keeps inline base64 without the opt-in header and sends EXIF-upright references with it across snapshot, earlier, and patches', async () => {
  const { app, request, cookie, id } = await startFixture();

  const entryIds: number[] = [];

  await app.harness.commit(async (tx) => {
    for (let index = 0; index < TRANSCRIPT_PAGE + 2; index++) {
      const entry = await tx.appendEntry(
        UserEntry,
        id,
        pictureEntry(
          `Message ${index}`,
          index,
          index === TRANSCRIPT_PAGE + 1
            ? [
                { mimeType: 'image/png', data: PNG_BASE64 },
                { mimeType: 'image/jpeg', data: ROTATED_JPEG_BASE64 },
              ]
            : [{ mimeType: 'image/png', data: PNG_BASE64 }],
        ),
      );

      entryIds.push(entry.id);
    }
  }, BACKGROUND_CONTEXT);

  const firstEntryId = entryIds[0];
  const latestEntryId = entryIds.at(-1);

  if (!firstEntryId || !latestEntryId) throw new Error('Missing entries.');

  const inlineSnap = await (
    await request('/api/tickets/PROJ-1', { headers: { Cookie: cookie } })
  ).json();

  expect(inlineSnap.messages.at(-1).images).toEqual([
    { mimeType: 'image/png', data: PNG_BASE64 },
    { mimeType: 'image/jpeg', data: ROTATED_JPEG_BASE64 },
  ]);

  const refHeaders = { Cookie: cookie, [IMAGE_REFS_HEADER]: IMAGE_REFS_VALUE };
  const refSnap = await (await request('/api/tickets/PROJ-1', { headers: refHeaders })).json();

  expect(refSnap.messages.at(-1).images).toEqual([
    {
      mimeType: 'image/png',
      url: `/api/tickets/PROJ-1/images/${latestEntryId}/0`,
      width: 40,
      height: 20,
    },
    {
      mimeType: 'image/jpeg',
      url: `/api/tickets/PROJ-1/images/${latestEntryId}/1`,
      width: 32,
      height: 64,
    },
  ]);

  const inlineEarlier = await (
    await request('/api/tickets/PROJ-1/earlier?pages=1', { headers: { Cookie: cookie } })
  ).json();

  expect(
    inlineEarlier.messages.find((m: { text: string }) => m.text === 'Message 0')?.images,
  ).toEqual([{ mimeType: 'image/png', data: PNG_BASE64 }]);

  const refEarlier = await (
    await request('/api/tickets/PROJ-1/earlier?pages=1', { headers: refHeaders })
  ).json();

  expect(refEarlier.messages.find((m: { text: string }) => m.text === 'Message 0')?.images).toEqual(
    [
      {
        mimeType: 'image/png',
        url: `/api/tickets/PROJ-1/images/${firstEntryId}/0`,
        width: 40,
        height: 20,
      },
    ],
  );

  const inlineStream = readStream(
    await request('/api/tickets/PROJ-1/events', { headers: { Cookie: cookie } }),
  );

  const refStream = readStream(
    await request('/api/tickets/PROJ-1/events', { headers: refHeaders }),
  );

  try {
    await eventually(
      () => inlineStream.state.events.length >= 1 && refStream.state.events.length >= 1,
    );

    expect(
      Bun.deepEquals(inlineStream.state.value, await app.conversations.snapshot('PROJ-1')),
    ).toBe(true);
    expect(
      Bun.deepEquals(
        refStream.state.value,
        await app.conversations.snapshot('PROJ-1', { imageRefs: true }),
      ),
    ).toBe(true);

    const appended = await app.harness.commit(
      (tx) =>
        tx.appendEntry(
          UserEntry,
          id,
          pictureEntry('After slide', 5000, [
            { mimeType: 'image/jpeg', data: ROTATED_JPEG_BASE64 },
          ]),
        ),
      BACKGROUND_CONTEXT,
    );

    await eventually(
      () => inlineStream.state.events.length >= 2 && refStream.state.events.length >= 2,
    );

    expect(inlineStream.state.events).toEqual(['snapshot', 'patch']);
    expect(refStream.state.events).toEqual(['snapshot', 'patch']);
    expect(refStream.state.patches[0]?.drop).toBe(1);
    expect(
      Bun.deepEquals(inlineStream.state.value, await app.conversations.snapshot('PROJ-1')),
    ).toBe(true);
    expect(
      Bun.deepEquals(
        refStream.state.value,
        await app.conversations.snapshot('PROJ-1', { imageRefs: true }),
      ),
    ).toBe(true);

    const refMessages = refStream.state.value?.messages as { images?: unknown[] }[];

    expect(refMessages.at(-1)?.images).toEqual([
      {
        mimeType: 'image/jpeg',
        url: `/api/tickets/PROJ-1/images/${appended.id}/0`,
        width: 32,
        height: 64,
      },
    ]);
  } finally {
    await inlineStream.close();
    await refStream.close();
  }
});

test('forwards the opt-in header through multiplexed /api/streams channel opens', async () => {
  const { app, request, cookie, id } = await startFixture();

  const entry = await app.harness.commit(
    (tx) =>
      tx.appendEntry(
        UserEntry,
        id,
        pictureEntry('Muxed', 1, [{ mimeType: 'image/png', data: PNG_BASE64 }]),
      ),
    BACKGROUND_CONTEXT,
  );

  const response = await request('/api/streams', { headers: { Cookie: cookie } });
  const reader = response.body?.getReader();

  if (!reader) throw new Error('Missing multiplex stream body.');

  let sessionId = '';
  let snapshotValue: Record<string, unknown> | undefined;

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => {
      if (event === MULTIPLEX_EVENTS.session) {
        sessionId = JSON.parse(data);
      } else if (event === MULTIPLEX_EVENTS.channelEvent) {
        const payload = JSON.parse(data) as { event: string; data: string };

        if (payload.event === 'snapshot') {
          snapshotValue = StreamSnapshotSchema.parse(JSON.parse(payload.data)).value;
        }
      }
    },
  });

  const decoder = new TextDecoder();

  const pump = (async () => {
    try {
      while (true) {
        const chunk = await reader.read();

        if (chunk.done) break;

        parser.feed(decoder.decode(chunk.value, { stream: true }));
      }
    } catch {
      // Closed by reader.cancel().
    }
  })();

  try {
    await eventually(() => Boolean(sessionId));

    const opened = await request(`/api/streams/${sessionId}/open`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        [IMAGE_REFS_HEADER]: IMAGE_REFS_VALUE,
      },
      body: JSON.stringify({ channels: [{ id: '1', path: '/api/tickets/PROJ-1/events' }] }),
    });

    expect(opened.status).toBe(200);
    await eventually(() => Boolean(snapshotValue));

    const messages = snapshotValue?.messages as { images?: unknown[] }[];

    expect(messages.at(-1)?.images).toEqual([
      {
        mimeType: 'image/png',
        url: `/api/tickets/PROJ-1/images/${entry.id}/0`,
        width: 40,
        height: 20,
      },
    ]);
  } finally {
    await reader.cancel();
    await pump;
  }
});

test('serves entry image bytes with immutable cache header, requires auth, and 404s unknown or cross-ticket ids', async () => {
  const { app, request, cookie, id } = await startFixture();

  const entry = await app.harness.commit(
    (tx) =>
      tx.appendEntry(
        UserEntry,
        id,
        pictureEntry('Two pictures', 1, [
          { mimeType: 'image/png', data: PNG_BASE64 },
          { mimeType: 'image/jpeg', data: ROTATED_JPEG_BASE64 },
        ]),
      ),
    BACKGROUND_CONTEXT,
  );

  const unauth = await request(`/api/tickets/PROJ-1/images/${entry.id}/0`);

  expect(unauth.status).toBe(401);

  const png = await request(`/api/tickets/PROJ-1/images/${entry.id}/0`, {
    headers: { Cookie: cookie },
  });

  expect(png.status).toBe(200);
  expect(png.headers.get('Content-Type')).toBe('image/png');
  expect(png.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
  expect(Buffer.from(await png.arrayBuffer())).toEqual(PNG_BYTES);

  const jpeg = await request(`/api/tickets/PROJ-1/images/${entry.id}/1`, {
    headers: { Cookie: cookie },
  });

  expect(jpeg.status).toBe(200);
  expect(jpeg.headers.get('Content-Type')).toBe('image/jpeg');
  expect(jpeg.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
  expect(Buffer.from(await jpeg.arrayBuffer())).toEqual(ROTATED_JPEG_BYTES);

  for (const missingPath of [
    `/api/tickets/PROJ-1/images/${entry.id}/2`,
    `/api/tickets/PROJ-1/images/999999/0`,
    `/api/tickets/PROJ-2/images/${entry.id}/0`,
    `/api/tickets/PROJ-999/images/${entry.id}/0`,
    `/api/tickets/PROJ-1/images/not-a-number/0`,
    `/api/tickets/PROJ-1/images/${entry.id}/-1`,
  ]) {
    expect((await request(missingPath, { headers: { Cookie: cookie } })).status).toBe(404);
  }
});

const attachSubagentWithPictures = async (
  app: Awaited<ReturnType<typeof startFixture>>['app'],
  ownerId: Awaited<ReturnType<typeof startFixture>>['id'],
) =>
  app.harness.commit(async (tx) => {
    const parentEntry = await tx.appendEntry(
      UserEntry,
      ownerId,
      pictureEntry('Parent picture', 1, [{ mimeType: 'image/png', data: PNG_BASE64 }]),
    );

    const child = await tx.createConversation({ ownership: { kind: 'ownerless' } });

    (await tx.doc(AgentsDoc, ownerId)).agents['42'] = {
      id: '42',
      role: 'reviewer',
      assignment: 'Inspect screenshot.',
      status: 'reported',
      conversationId: child.id,
    };

    await tx.appendEntry(UserEntry, child.id, {
      model: [{ role: 'user', content: 'Inspect screenshot.', timestamp: 1 }],
    });

    const childEntry = await tx.appendEntry(
      UserEntry,
      child.id,
      pictureEntry('Subagent screenshot', 2, [
        { mimeType: 'image/png', data: PNG_BASE64 },
        { mimeType: 'image/jpeg', data: ROTATED_JPEG_BASE64 },
      ]),
    );

    return { parentEntryId: parentEntry.id, childEntryId: childEntry.id };
  }, BACKGROUND_CONTEXT);

test('honors X-Visor-Images on subagent transcripts and serves isolated subagent image bytes', async () => {
  const { app, request, cookie, id } = await startFixture();
  const { parentEntryId, childEntryId } = await attachSubagentWithPictures(app, id);
  const refHeaders = { Cookie: cookie, [IMAGE_REFS_HEADER]: IMAGE_REFS_VALUE };

  const inlineRes = await request('/api/tickets/PROJ-1/agents/42', {
    headers: { Cookie: cookie },
  });

  const inline = await inlineRes.json();

  expect(inline.messages.at(-1).images).toEqual([
    { mimeType: 'image/png', data: PNG_BASE64 },
    { mimeType: 'image/jpeg', data: ROTATED_JPEG_BASE64 },
  ]);

  const refRes = await request('/api/tickets/PROJ-1/agents/42', { headers: refHeaders });
  const ref = await refRes.json();

  expect(ref.messages.at(-1).images).toEqual([
    {
      mimeType: 'image/png',
      url: `/api/tickets/PROJ-1/agents/42/images/${childEntryId}/0`,
      width: 40,
      height: 20,
    },
    {
      mimeType: 'image/jpeg',
      url: `/api/tickets/PROJ-1/agents/42/images/${childEntryId}/1`,
      width: 32,
      height: 64,
    },
  ]);

  const etag = refRes.headers.get('ETag') ?? '';

  expect(refRes.headers.get('Vary')).toContain(IMAGE_REFS_HEADER);
  expect(etag).toStartWith('W/"');
  expect(etag).not.toBe(inlineRes.headers.get('ETag'));
  expect(
    (
      await request('/api/tickets/PROJ-1/agents/42', {
        headers: { ...refHeaders, 'If-None-Match': etag },
      })
    ).status,
  ).toBe(304);

  expect((await request(`/api/tickets/PROJ-1/agents/42/images/${childEntryId}/0`)).status).toBe(
    401,
  );

  const png = await request(`/api/tickets/PROJ-1/agents/42/images/${childEntryId}/0`, {
    headers: { Cookie: cookie },
  });

  expect(png.status).toBe(200);
  expect(png.headers.get('Content-Type')).toBe('image/png');
  expect(png.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
  expect(Buffer.from(await png.arrayBuffer())).toEqual(PNG_BYTES);

  for (const missingPath of [
    `/api/tickets/PROJ-1/agents/42/images/${childEntryId}/2`,
    `/api/tickets/PROJ-1/agents/42/images/${parentEntryId}/0`,
    `/api/tickets/PROJ-1/images/${childEntryId}/0`,
    `/api/tickets/PROJ-1/agents/99/images/${childEntryId}/0`,
    `/api/tickets/PROJ-2/agents/42/images/${childEntryId}/0`,
    `/api/tickets/PROJ-1/agents/bad/images/${childEntryId}/0`,
  ]) {
    expect((await request(missingPath, { headers: { Cookie: cookie } })).status).toBe(404);
  }
});

test('honors X-Visor-Images on workspace snapshot mutations', async () => {
  const { app, request, cookie } = await startFixture();
  const chat = await app.chats.createChat({ content: 'Runtime chat', mode: 'folder' });
  const chatId = await app.conversations.conversationId(chat.key);

  await (
    await app.harness.conversation(chatId, BACKGROUND_CONTEXT)
  )?.waitForIdle(BACKGROUND_CONTEXT);

  const entry = await app.harness.commit(
    (tx) =>
      tx.appendEntry(
        UserEntry,
        chatId,
        pictureEntry('With picture', 1, [{ mimeType: 'image/png', data: PNG_BASE64 }]),
      ),
    BACKGROUND_CONTEXT,
  );

  const inline = await (
    await request(`/api/tickets/${chat.key}/workspace-runtime`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceRuntime: 'container' }),
    })
  ).json();

  expect(inline.messages.at(-1).images).toEqual([{ mimeType: 'image/png', data: PNG_BASE64 }]);

  const ref = await (
    await request(`/api/tickets/${chat.key}/workspace-runtime`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        [IMAGE_REFS_HEADER]: IMAGE_REFS_VALUE,
      },
      body: JSON.stringify({ workspaceRuntime: 'host' }),
    })
  ).json();

  expect(ref.messages.at(-1).images).toEqual([
    {
      mimeType: 'image/png',
      url: `/api/tickets/${chat.key}/images/${entry.id}/0`,
      width: 40,
      height: 20,
    },
  ]);
});
