import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';
import type { Appearance } from '@visor/shared/appearance/themes';
import { HOME_ASSISTANT_VOICE_PATH } from '@visor/shared/integrations/home-assistant';
import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CLAIM_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_INSTANCE_HEADER,
  LINK_NOW_PATH,
  LINK_SIGNATURE_HEADER,
  LINK_SYNC_PATH,
  LINK_VERSION,
} from '@visor/shared/link';
import { PUSH_RELAY_PATH } from '@visor/shared/push';

import { createLocalFixture } from '~/server/auth/local.fixture';
import { createOwnerPhoto, MAX_PHOTO_BYTES } from '~/server/auth/owner-photo';
import { createMemorySecretRows, type SecretRows } from '~/server/database/secret-rows';
import { savedLinks, signedPost } from '~/server/link/link-state.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();

  mock.restore();
});

const SELF = 'https://visor-tower.example.test';
const PEER = 'https://pi-mac.example.test';

const linkedGroup = () => {
  const links = savedLinks([
    { url: SELF, name: 'Tower' },
    { url: PEER, name: 'Mac' },
    { url: 'https://pi-third.example.test', name: 'Third' },
  ]);

  return { links, saved: links.row(SELF) };
};

type Links = ReturnType<typeof linkedGroup>['links'];

const existingPhoto = async (database: string) => {
  const photo = createOwnerPhoto(database);
  const bytes = new Uint8Array(MAX_PHOTO_BYTES);

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  await photo.write(bytes);

  return { photo, bytes };
};

// A call from Mac, signed as Mac signs it over a text body; a stream goes out under what a short
// body would have been signed with, as a caller that lies about its body would send it.
const linkedRequest =
  (api: ReturnType<typeof createApiHandler>, origin: string, links: Links) =>
  (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
    api.fetch(
      new Request(`${origin}${path}`, {
        method: 'POST',
        headers: {
          host: new URL(origin).host,
          'content-type': 'application/json',
          ...signedPost(links.signer(PEER), SELF, path, typeof body === 'string' ? body : '{}'),
          ...headers,
        },
        body,
      }),
    );

const fixture = async () => {
  spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Fixture peers are offline.'));

  const local = await createLocalFixture();

  cleanups.push(local.close);

  const { saved, links } = linkedGroup();
  const rows = createMemorySecretRows({ link: saved });
  // The first trade round runs in the background as the app opens, and saves when it's done.
  const firstSave = Promise.withResolvers<void>();

  const secrets: SecretRows = (name) => {
    const row = rows(name);

    return name === 'link'
      ? {
          ...row,
          write: async (value) => {
            await row.write(value);
            firstSave.resolve();
          },
        }
      : row;
  };

  const settings = await createSettingsRepository(local.store);
  const config = { ...loadConfig({ PUBLIC_ORIGIN: local.origin }), database: local.database };
  const { photo, bytes } = await existingPhoto(local.database);

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    owner: local.owner,
    settings,
    secrets,
    jiraReader: async () => [],
    linkedProfile: { fields: local.auth.linkedFields(), issueClaim: local.auth.issueLinkedClaim },
  });

  cleanups.push(() => app.close());

  const api = createApiHandler(app, config, local.auth);

  cleanups.push(api.close);

  const request = linkedRequest(api, config.origin, links);

  return {
    app,
    links,
    group: links.group,
    photo,
    bytes,
    secrets,
    settings,
    request,
    firstSave: firstSave.promise,
  };
};

const syncInput = (f: Awaited<ReturnType<typeof fixture>>) => {
  const encoded = Buffer.from(f.bytes).toString('base64');
  const at = Date.now() + 60_000;

  const appearance: Appearance = {
    theme: 'dracula',
    custom: [],
    sidebarDensity: 'compact',
    sidebarWidths: { navigation: 310, details: 420 },
  };

  const shared = { photo: { value: encoded, at }, appearance: { value: appearance, at } };
  const input = JSON.stringify({ version: LINK_VERSION, group: f.group.signed, shared });

  return { appearance, shared, input };
};

it('syncs appearance and all three members with an existing owner photo larger than the ordinary JSON limit', async () => {
  const f = await fixture();
  const { appearance, shared, input } = syncInput(f);
  const urls = f.group.members.map((member) => member.url);

  expect(Buffer.byteLength(input)).toBeGreaterThan(65_536);

  const response = await f.request(LINK_SYNC_PATH, input);

  expect(response.status).toBe(200);

  // The photo is the one already here, so only its bytes are the same; its stamp stays this one's.
  const kept = { appearance: shared.appearance, photo: { value: shared.photo.value } };

  expect(await response.json()).toMatchObject({ shared: kept });
  expect((await f.app.dashboard()).appearance).toEqual(appearance);
  expect(await f.photo.read()).toEqual({ bytes: f.bytes, type: 'image/png' });
  expect(f.app.link.view()).toMatchObject({
    linked: true,
    members: urls.map((url) => ({ url })),
  });
  expect((await f.settings.read()).settings.instances).toMatchObject(
    urls.slice(1).map((url) => ({ url })),
  );
  expect(await f.secrets('link').read()).toMatchObject({ shared: kept });
});

// Calls no member signed for this instance and these bytes: under another key, in a stranger's
// name, for another instance, and over another body.
const unsigned = (f: Awaited<ReturnType<typeof fixture>>, path: string, body: string) => {
  const other = linkedGroup().links.signer(PEER);
  const mac = f.links.signer(PEER);

  return [
    signedPost(other, SELF, path, body),
    signedPost({ ...other, self: 'https://stranger.example.test' }, SELF, path, body),
    signedPost(mac, 'https://pi-third.example.test', path, body),
    signedPost(mac, SELF, path, `${body} `),
    { [LINK_SIGNATURE_HEADER]: '' },
  ];
};

it('rejects syncs no member signed for it, even with a valid large payload, and one sent twice', async () => {
  const f = await fixture();
  const { input } = syncInput(f);

  for (const headers of unsigned(f, LINK_SYNC_PATH, input))
    expect((await f.request(LINK_SYNC_PATH, input, headers)).status).toBe(401);

  const once = signedPost(f.links.signer(PEER), SELF, LINK_SYNC_PATH, input);

  expect((await f.request(LINK_SYNC_PATH, input, once)).status).toBe(200);
  expect((await f.request(LINK_SYNC_PATH, input, once)).status).toBe(401);
});

it('hands out a sign-in and what it has on now only to a member that signed for them', async () => {
  const f = await fixture();

  for (const path of [LINK_CLAIM_PATH, LINK_NOW_PATH]) {
    for (const headers of unsigned(f, path, '{}'))
      expect((await f.request(path, '{}', headers)).status).toBe(401);

    expect((await f.request(path, '{}')).status).toBe(200);
  }
});

it("gives a linked instance's frame no chat this one's Today doesn't show, and a stranger nothing", async () => {
  const f = await fixture();
  const body = JSON.stringify({ key: 'chat-11111111-1111-4111-8111-111111111111' });

  for (const stranger of unsigned(f, LINK_FRAME_CHAT_PATH, body))
    expect((await f.request(LINK_FRAME_CHAT_PATH, body, stranger)).status).toBe(401);

  const hidden = await f.request(LINK_FRAME_CHAT_PATH, body);

  expect(hidden.status).toBe(404);
  expect(await hidden.json()).toEqual({ error: 'That chat isn’t shown.' });
});

it('refuses a stranger before reading a body that never finishes', async () => {
  const f = await fixture();

  const wrong = {
    authorization: `Bearer pil_${'a'.repeat(43)}`,
    [LINK_INSTANCE_HEADER]: 'https://stranger.example.test',
  };

  for (const path of [
    LINK_SYNC_PATH,
    LINK_BACKEND_PATH,
    PUSH_RELAY_PATH,
    HOME_ASSISTANT_VOICE_PATH,
  ]) {
    let cancelled = false;

    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"group":'));
      },
      cancel() {
        cancelled = true;
      },
    });

    const response = await f.request(path, stalled, wrong);

    expect(response.status).toBe(401);
    expect(cancelled).toBe(true);
  }
});

it('bounds streamed link sync bodies regardless of the claimed content length', async () => {
  const f = await fixture();

  await f.firstSave;

  const before = await f.secrets('link').read();
  const limit = Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 65_536;

  const oversized = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(limit));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });

  const response = await f.request(LINK_SYNC_PATH, oversized, { 'content-length': '2' });

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    code: 'invalid-request',
    error: 'Request is too large.',
  });
  expect(await f.secrets('link').read()).toEqual(before);
});

it('keeps the smaller invite request limit', async () => {
  const f = await fixture();
  const invite = await f.request(LINK_ACCEPT_PATH, JSON.stringify({ token: 'x'.repeat(65_536) }));

  expect(invite.status).toBe(400);
  expect(await invite.json()).toEqual({ code: 'invalid-request', error: 'Request is too large.' });
});

it('still validates linked photo bytes within the larger sync body allowance', async () => {
  const f = await fixture();
  const tooLarge = new Uint8Array(MAX_PHOTO_BYTES + 1);

  tooLarge.set(f.bytes);

  for (const [index, bytes] of [
    new TextEncoder().encode('<svg onload="x"/>'),
    tooLarge,
  ].entries()) {
    const response = await f.request(
      LINK_SYNC_PATH,
      JSON.stringify({
        version: LINK_VERSION,
        group: f.group.signed,
        shared: {
          photo: { value: Buffer.from(bytes).toString('base64'), at: Date.now() + 60_000 + index },
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(await f.photo.read()).toEqual({ bytes: f.bytes, type: 'image/png' });
  }
});

it('records only the shared values it could install', async () => {
  const f = await fixture();
  const at = Date.now() + 60_000;

  const sync = async (shared: Record<string, unknown>) => {
    const response = await f.request(
      LINK_SYNC_PATH,
      JSON.stringify({ version: LINK_VERSION, group: f.group.signed, shared }),
    );

    return ((await response.json()) as { shared: Record<string, unknown> }).shared;
  };

  const refused = await sync({
    windowLook: { value: { opacity: 0.1, blur: 0 }, at },
    password: { value: 'not a hash', at },
  });

  expect(refused).not.toHaveProperty('windowLook');
  expect(refused).not.toHaveProperty('password');

  const look = { opacity: 0.8, blur: 12 };

  expect((await sync({ windowLook: { value: look, at: at + 1 } })).windowLook).toEqual({
    value: look,
    at: at + 1,
  });
});
