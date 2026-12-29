import { afterEach, expect, test } from 'bun:test';

import type { FrameChatWords } from '@visor/frame-shared/wire/frame';
import { LINK_SYNC_PATH, LINK_VERSION } from '@visor/shared/link/link';
import type { LinkedItem } from '@visor/shared/link/link';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';

import { createLocalFixture } from '~/server/auth/local.fixture';
import { awayClock, downFirst, every, expectRecovery, flapping } from '~/server/cache/away.fixture';
import { createAuthority } from '~/server/sharing/authority';

import { parseShared } from './config';
import { readGroup, sealGroup } from './group-document';
import type { LinkCaller } from './group-document';
import {
  closeLinked,
  imacUrl,
  linkedTrio,
  linkNetwork,
  macbookUrl,
  towerUrl,
} from './link-network.fixture';
import type { LinkedNode } from './link-network.fixture';
import { receivedCall, sealedGroup, signedPost } from './link-state.fixture';
import { newSigningKeys } from './signing';
import type { SigningKeys } from './signing';
import { parseExchange } from './trade';
import type { FieldStore } from './trade';
import { UNCONSTRAINED_AUTHORITY } from './unconstrained-authority.fixture';

afterEach(closeLinked);

test('GitHub repository scope is not accepted as a shared preference', () => {
  expect(parseShared({ githubRepositories: { value: 'organizations', at: 1234 } })).toEqual({});
});

test('a group with a member that doesn’t read is refused whole', () => {
  const { group, signing } = sealedGroup([
    { url: 'https://visor-tower.example.com', name: 'Tower' },
    { url: 'https://pi-macbook.example.com', name: 'MacBook' },
  ]);

  const [tower, macbook] = group.members;

  const broken = JSON.stringify({
    ...JSON.parse(group.signed.body),
    members: [tower, { ...macbook, key: 'x' }],
  });

  const loose = JSON.stringify({
    ...JSON.parse(group.signed.body),
    members: [tower, { ...macbook, ca: UNCONSTRAINED_AUTHORITY }],
  });

  expect(readGroup({ ...group.signed, body: loose })?.members[1]).toEqual(macbook);
  expect(readGroup(group.signed)).toEqual(group);
  expect(readGroup({ ...group.signed, body: broken })).toBeUndefined();
  expect(signing(group.master).publicKey).toBe(tower?.key ?? '');
});

test('backend control requires linked identity and targets only current members', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const initial = await macbook.service.backends();
  const towerBoot = initial.find(({ url }) => url === towerUrl)?.backend?.bootId;

  expect(initial).toHaveLength(3);
  await expect(
    macbook.service.restartBackend({ url: 'https://stranger.example.test', bootId: towerBoot }),
  ).rejects.toThrow('linked instance');
  await macbook.service.restartBackend({ url: towerUrl, bootId: towerBoot });
  expect(tower.restarts).toBe(1);
  await expect(
    macbook.service.restartBackend({ url: towerUrl, bootId: towerBoot }),
  ).rejects.toThrow('changed');
  expect(tower.restarts).toBe(1);
  imac.online = false;
  expect((await macbook.service.backends()).find(({ url }) => url === imacUrl)).toEqual({
    url: imacUrl,
  });
  expect(await macbook.service.backends(macbookUrl)).toHaveLength(1);
  await macbook.service.remove({ url: imacUrl });
  await expect(macbook.service.restartBackend({ url: imacUrl, bootId: 'iMac-0' })).rejects.toThrow(
    'linked instance',
  );
});

test('a member can tell another to update, and stops being able to once it is removed', async () => {
  const { tower, macbook } = await linkedTrio();

  tower.leadsUpdate = true;
  await expect(macbook.service.updateBackend(towerUrl)).rejects.toThrow('comes last');
  expect(tower.updates).toBe(0);
  tower.leadsUpdate = false;

  expect((await macbook.service.peerStatus(towerUrl)).update).toEqual({ state: 'ready' });
  expect((await macbook.service.updateBackend(towerUrl)).update).toEqual({ state: 'updating' });
  expect(tower.updates).toBe(1);

  await tower.service.remove({ url: macbookUrl });
  await expect(macbook.service.updateBackend(towerUrl)).rejects.toThrow();
  expect(tower.updates).toBe(1);
});

const ownerProfile = async (password: string) => {
  const f = await createLocalFixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, password);

  const signIn = async (with_: string) =>
    f.cookieHeaders(
      await f.auth.signIn(new Headers({ origin: f.origin }), {
        username: f.owner.username,
        password: with_,
      }),
    );

  return { ...f, local: local.headers, signIn, password: f.auth.linkedFields().password };
};

test('joining keeps password sessions signed in, and a password changed elsewhere ends them', async () => {
  const mac = await ownerProfile('fixture-mac-password');
  const cake = await ownerProfile('fixture-cake-password');

  try {
    await mac.auth.changePassword(mac.local, 'fixture-mac-password', 'fixture-mac-changed');

    const lan = await cake.signIn('fixture-cake-password');
    const net = linkNetwork();
    const leader = await net.add(towerUrl, 'Mac', {}, { password: mac.password });
    const joining = await net.add(macbookUrl, 'Cake', {}, { password: cake.password });
    const { code } = await leader.service.invite({ origin: towerUrl });

    await joining.service.join({ code, origin: macbookUrl });
    await joining.tick();
    await leader.tick();

    expect(await cake.password.read()).toEqual(await mac.password.read());
    expect((await cake.auth.session(lan))?.authSource).toBe('password');

    const again = await cake.signIn('fixture-mac-changed');

    await leader.tick();
    expect(await cake.auth.session(again)).not.toBeNull();

    await mac.auth.changePassword(mac.local, 'fixture-mac-changed', 'fixture-mac-latest');
    await leader.tick();

    expect(await cake.password.read()).toEqual(await mac.password.read());
    expect(await cake.auth.session(lan)).toBeNull();
    expect(await cake.auth.session(again)).toBeNull();
    expect(await cake.auth.session(cake.local)).not.toBeNull();
  } finally {
    await mac.close();
    await cake.close();
  }
});

test('joining takes the group’s settings and keeps its own where the group has none', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await macbook.tick();
  await tower.tick();

  const keys = { 'app.sidebar': ['Mod+b'] };

  expect(macbook.values).toEqual({ name: 'Chell', password: 'hash-1', keybindings: keys });
  expect(imac.values).toEqual({ name: 'Chell', password: 'hash-1', keybindings: keys });
  expect(tower.values.keybindings).toEqual(keys);
  expect(tower.instances.map((member) => member.name)).toEqual(['MacBook', 'iMac']);
  expect(imac.instances.map((member) => member.name)).toEqual(['Tower', 'MacBook']);
  expect(macbook.service.view()).toMatchObject({
    linked: true,
    self: macbookUrl,
    master: towerUrl,
  });
});

test("an instance's badge reaches the others, and a short name from older code is dropped", async () => {
  const { tower, macbook, imac } = await linkedTrio();

  macbook.badge = { icon: 'apple', shortName: 'LM' };
  await macbook.tick();
  await tower.tick();
  await imac.tick();

  const seen = (node: LinkedNode) => node.instances.find((member) => member.url === macbookUrl);

  expect(seen(tower)).toEqual({ url: macbookUrl, name: 'MacBook', icon: 'apple' });
  expect(seen(imac)).toEqual({ url: macbookUrl, name: 'MacBook', icon: 'apple' });
});

test('Show thinking follows between linked instances, and turning it off there turns it off here', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  macbook.values.showThinking = true;
  await macbook.tick();
  await tower.tick();
  expect([tower.values.showThinking, imac.values.showThinking]).toEqual([true, true]);

  imac.values.showThinking = undefined;
  await imac.tick();
  await tower.tick();
  expect([tower.values.showThinking, macbook.values.showThinking]).toEqual([undefined, undefined]);
});

test('sidebar widths follow appearance through the leader and the newest edit wins', async () => {
  const { tower, macbook, imac, advance } = await linkedTrio();

  const appearance = {
    theme: 'nord',
    custom: [],
    sidebarWidths: { navigation: 378, details: 412 },
  };

  tower.values.appearance = appearance;
  await tower.tick();
  expect(macbook.values.appearance).toEqual(appearance);
  expect(imac.values.appearance).toEqual(appearance);
  macbook.online = false;
  advance();
  imac.values.appearance = { ...appearance, sidebarWidths: { navigation: 400, details: 412 } };
  await imac.tick();
  advance();
  macbook.values.appearance = { ...appearance, sidebarWidths: { navigation: 378, details: 480 } };
  macbook.online = true;
  await macbook.tick();
  await tower.tick();
  expect(tower.values.appearance).toEqual(macbook.values.appearance);
  expect(imac.values.appearance).toEqual(macbook.values.appearance);
  expect(imac.values.appearance).toEqual({
    ...appearance,
    sidebarWidths: { navigation: 378, details: 480 },
  });
});

test('a change anywhere reaches the rest through the leader, and an invite works once', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  macbook.values.keybindings = { 'app.palette': ['Mod+k'] };
  await macbook.tick();
  await tower.tick();
  expect(imac.values.keybindings).toEqual({ 'app.palette': ['Mod+k'] });

  delete imac.values.keybindings;
  await imac.tick();
  await tower.tick();
  expect(macbook.values.keybindings).toBeUndefined();

  const { code } = await tower.service.invite({ origin: towerUrl });
  const net = linkNetwork();
  const stranger = await net.add('https://pi-other.example.com', 'Other');

  await expect(stranger.service.join({ code, origin: stranger.url })).rejects.toThrow();
});

test('with the leader away each keeps working, and the newer change wins when it’s back', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  tower.online = false;
  imac.values.name = 'Chell L';
  await imac.tick();
  expect(imac.values.name).toBe('Chell L');
  macbook.values.name = 'Chell Johnson';
  await macbook.tick();

  tower.online = true;
  await tower.service.linkedNow();
  await tower.tick();
  expect([tower.values.name, imac.values.name, macbook.values.name]).toEqual([
    'Chell Johnson',
    'Chell Johnson',
    'Chell Johnson',
  ]);
});

test('one taken for away shows as back once it trades, with no wait to be asked again', async () => {
  const { tower, macbook } = await linkedTrio();

  macbook.online = false;
  expect((await tower.service.linkedNow())[0]?.error).toContain("isn't answering");

  macbook.online = true;
  macbook.values.name = 'Chell Johnson';
  await macbook.tick();
  expect((await tower.service.linkedNow())[0]?.error).toBeUndefined();
});

test('any instance can be made the leader, and a removed one stands alone again', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await imac.service.setMaster({ url: macbookUrl });
  await macbook.tick();
  expect(tower.service.view()).toMatchObject({ master: macbookUrl });
  expect(imac.service.forward()).toBe(macbookUrl);
  expect(macbook.service.forward()).toBeUndefined();

  await expect(tower.service.remove({ url: macbookUrl })).rejects.toThrow('lead');
  await macbook.service.remove({ url: towerUrl });
  expect(tower.service.view()).toEqual({ linked: false });
  expect(tower.instances).toEqual([]);
  await imac.tick();
  expect(imac.instances.map((member) => member.url)).toEqual([macbookUrl]);
});

test('a leader left alone in its group can leave it, though not while others remain', async () => {
  const { tower } = await linkedTrio();

  await expect(tower.service.remove({ url: towerUrl })).rejects.toThrow('lead');
  await tower.service.remove({ url: macbookUrl });
  await tower.service.remove({ url: imacUrl });
  await tower.service.remove({ url: towerUrl });
  expect(tower.service.view()).toEqual({ linked: false });
});

test('a linked instance signs the owner in on another', async () => {
  const { macbook } = await linkedTrio();

  expect(await macbook.service.signIn({ url: towerUrl })).toEqual({
    url: `${towerUrl}/api/auth/linked?claim=claim-for-Tower`,
    from: macbook.url,
  });
  expect(await macbook.service.signIn({ url: towerUrl, next: '/chat/chat-1' })).toMatchObject({
    url: `${towerUrl}/api/auth/linked?claim=claim-for-Tower&next=%2Fchat%2Fchat-1`,
  });
  expect(await macbook.service.signIn({ url: towerUrl, next: '//evil' })).toMatchObject({
    url: `${towerUrl}/api/auth/linked?claim=claim-for-Tower`,
  });
});

const active: LinkedItem = {
  key: 'chat-1',
  summary: 'Running chat',
  kind: 'chat',
  status: 'running',
  updatedAt: '2026-10-29T12:00:00Z',
};

test('linked peers read sessions, with shared reads and offline peers saying so', async () => {
  const { tower, macbook, imac, advance } = await linkedTrio();

  tower.items = [active];
  imac.items = [{ ...active, summary: 'Other chat' }];

  const [first, second] = await Promise.all([
    macbook.service.linkedNow(),
    macbook.service.linkedNow(),
  ]);

  expect(first).toEqual(second);
  expect(first.map(({ instance, items }) => [instance.url, items[0]?.summary])).toEqual([
    [towerUrl, 'Running chat'],
    [imacUrl, 'Other chat'],
  ]);
  expect(tower.reads).toBe(1);
  expect(imac.reads).toBe(1);
  imac.online = false;
  advance(30_000);
  expect(
    (await macbook.service.linkedNow()).map(({ instance, items, error }) => [
      instance.url,
      items.length,
      error,
    ]),
  ).toEqual([
    [towerUrl, 1, undefined],
    [imacUrl, 0, "iMac isn't answering. It may be asleep or off this network."],
  ]);
});

test("a peer's own Needs you rows come with what it has on now, and an older one's are none", async () => {
  const { tower, macbook } = await linkedTrio();

  const review: NeedsYouItem = {
    id: 'review:example/storefront#7:review',
    kind: 'review',
    state: 'review',
    label: 'storefront#7',
    title: 'Tidy the cart',
    action: 'Review PR',
    reason: 'Requested by glados on storefront#7',
    target: { kind: 'pull', repository: 'example/storefront', number: 7 },
    pulls: ['example/storefront#7'],
  };

  tower.items = [active];
  tower.needs = [review];

  expect(
    (await macbook.service.linkedNow()).map(({ instance, items, needs }) => [
      instance.url,
      items.length,
      needs,
    ]),
  ).toEqual([
    [towerUrl, 1, [review]],
    [imacUrl, 0, undefined],
  ]);
});

const drive = async (up: (at: number) => boolean, polls: number[]) => {
  const { tower, macbook, advance } = await linkedTrio();
  const clock = awayClock();
  const never = new Promise<void>(() => {});

  tower.items = [active];

  const found = await clock.poll(
    polls,
    () => macbook.service.linkedNow(),
    (ms) => {
      advance(ms);
      tower.hold = up(clock.elapsed()) ? undefined : never;
    },
  );

  return found.map(({ at, answer, waited }) => ({
    at,
    summary: answer.find(({ instance }) => instance.url === towerUrl)?.items[0]?.summary,
    waited,
  }));
};

const expectBack = (
  up: (at: number) => boolean,
  found: Awaited<ReturnType<typeof drive>>,
  downs: number,
) =>
  expectRecovery(
    up,
    found.map(({ summary, ...poll }) => ({ ...poll, online: summary !== undefined })),
    { downs, freshMs: 30_000 },
  );

test.each([
  ['every 15 seconds', every(15_000, 180_000)],
  ['every 30 seconds', every(30_000, 180_000)],
  ['once, then after five minutes with no polls', [0, 300_000, 315_000]],
])(
  'a peer away at first shows what it has on within one ask again, polled %s',
  async (_name, polls) => {
    const found = await drive(downFirst, polls);

    expectBack(downFirst, found, 1);
    expect(found.at(-1)?.summary).toBe('Running chat');
  },
);

test('a peer that comes and goes is shown as it is, and a poll never waits on it twice', async () => {
  const found = await drive(flapping, every(15_000, 360_000));

  expectBack(flapping, found, 2);
  expect(found.some(({ summary }) => summary === undefined)).toBe(true);
  expect(found.at(-1)?.summary).toBe('Running chat');
});

test('linked peers say whether the owner is at their Mac and whether its desktop app listens, and one that stops answering drops out', async () => {
  const { tower, macbook, advance } = await linkedTrio();
  const away = { active: false, visor: false };

  expect(await tower.service.linkedDesks()).toEqual([
    { instance: 'MacBook', ...away },
    { instance: 'iMac', ...away },
  ]);

  macbook.desk = { active: true, visor: true };
  advance();
  expect(await tower.service.linkedDesks()).toEqual([
    { instance: 'MacBook', active: true, visor: true },
    { instance: 'iMac', ...away },
  ]);

  macbook.online = false;
  expect((await tower.service.linkedDesks())[0]).toEqual({
    instance: 'MacBook',
    active: true,
    visor: true,
  });
  advance();
  expect(await tower.service.linkedDesks()).toEqual([{ instance: 'iMac', ...away }]);
});

test('the leader hands each notice on to every other Mac’s desktop app, naming where it came from, and hears which took it', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const notice = { title: 'Morning briefing', body: 'Replied', path: '/chat/c', tag: 'c' };

  imac.told = true;

  expect(await tower.service.tellDesktops(notice)).toEqual(['iMac']);
  expect(
    await tower.service.tellDesktops(
      { ...notice, tag: 'd', instance: { url: macbook.url, name: 'MacBook' } },
      macbook.url,
    ),
  ).toEqual(['iMac']);

  imac.online = false;
  expect(await tower.service.tellDesktops(notice)).toEqual([]);

  expect(macbook.shown).toEqual([
    { ...notice, instance: { url: tower.url, name: 'Tower' } },
    { ...notice, instance: { url: tower.url, name: 'Tower' } },
  ]);
  expect(imac.shown).toEqual([
    { ...notice, instance: { url: tower.url, name: 'Tower' } },
    { ...notice, tag: 'd', instance: { url: macbook.url, name: 'MacBook' } },
  ]);
});

test('a cleared notice goes to the leader, which tells every other instance but the one it came from', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const cleared = { notices: [{ origin: macbook.url, tag: 'chat-9' }] };

  await macbook.service.clearElsewhere(cleared);
  await tower.service.clearElsewhere(cleared, macbook.url);
  await imac.service.clearElsewhere(cleared, tower.url);

  expect(tower.cleared).toEqual([cleared]);
  expect(macbook.cleared).toBeUndefined();
  expect(imac.cleared).toEqual([cleared]);
});

test('a notice goes on to the leader alone, and one that cannot reach it is let go', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const notice = { title: 'Morning briefing', body: 'Replied', path: '/chat/c', tag: 'c' };

  await macbook.service.forwardNotice(notice);
  await tower.service.forwardNotice(notice);
  tower.online = false;
  await imac.service.forwardNotice(notice);

  expect(tower.relayed).toEqual([notice]);
  expect(macbook.relayed).toBeUndefined();
  expect(imac.relayed).toBeUndefined();
});

test('a linked peer reads a chat as its frame would show it', async () => {
  const { tower, macbook } = await linkedTrio();
  const chat: FrameChatWords = { title: 'Porch lights', running: true, messages: [] };

  tower.chats = { 'chat-1': chat };
  expect(await macbook.service.frameChatOn(towerUrl, 'chat-1')).toEqual(chat);
  expect(await macbook.service.frameChatOn(towerUrl, 'chat-2')).toBeUndefined();
  expect(
    await macbook.service.frameChatOn('https://stranger.example.com', 'chat-1'),
  ).toBeUndefined();
});

test('removing a peer invalidates cached sessions immediately', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  imac.items = [active];
  expect((await macbook.service.linkedNow()).some(({ instance }) => instance.url === imacUrl)).toBe(
    true,
  );
  await tower.service.remove({ url: imacUrl });
  await macbook.tick();
  expect((await macbook.service.linkedNow()).some(({ instance }) => instance.url === imacUrl)).toBe(
    false,
  );
  expect(await imac.service.linkedNow()).toEqual([]);
});

test('a value that can’t be saved is tried again, and never undoes the newer change', async () => {
  const { tower, macbook } = await linkedTrio();

  tower.values.name = 'Newer name';
  await tower.tick();

  macbook.failing = new Set(['name']);
  await macbook.tick();
  await macbook.tick();
  await tower.tick();
  expect(tower.values.name).toBe('Newer name');

  macbook.failing = undefined;
  await macbook.tick();
  expect(macbook.values.name).toBe('Newer name');
});

test('an instance list that can’t be saved holds up no trade, and is saved once it can be', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const badge = () => macbook.instances.find(({ url }) => url === imacUrl)?.icon;

  macbook.failing = new Set(['instances']);
  imac.badge = { icon: 'laptop' };
  await imac.tick();
  tower.values.name = 'Newer name';
  await tower.tick();
  expect(macbook.values.name).toBe('Newer name');
  expect(badge()).toBeUndefined();

  macbook.failing = undefined;
  await macbook.service.trade();
  expect(badge()).toBe('laptop');
});

test('a value turned down here isn’t taken or tried again until a newer one comes', async () => {
  const { tower, macbook } = await linkedTrio();

  macbook.invalid = new Set(['name']);
  tower.values.name = 'Turned down';
  await tower.tick();
  await tower.tick();
  await macbook.tick();
  expect(macbook.rejections).toBe(1);
  expect(macbook.values.name).toBe('Chell');
  expect(tower.values.name).toBe('Turned down');

  macbook.invalid = undefined;
  tower.values.name = 'Taken';
  await tower.tick();
  expect(macbook.values.name).toBe('Taken');
});

const joinedUnsaved = async (trouble: 'failing' | 'invalid') => {
  const net = linkNetwork();
  const tower = await net.add(towerUrl, 'Tower', { keybindings: { 'app.sidebar': ['Mod+j'] } });

  const macbook = await net.add(macbookUrl, 'MacBook', {
    keybindings: { 'app.sidebar': ['Mod+b'] },
  });

  macbook[trouble] = new Set(['keybindings']);

  const { code } = await tower.service.invite({ origin: towerUrl });

  await macbook.service.join({ code, origin: macbookUrl });
  await tower.tick();

  expect(macbook.values.keybindings).toEqual({ 'app.sidebar': ['Mod+b'] });
  expect(tower.values.keybindings).toEqual({ 'app.sidebar': ['Mod+j'] });

  macbook[trouble] = undefined;

  return { tower, macbook };
};

test('a group’s value that can’t be saved on joining is tried again, and never replaced by the one here', async () => {
  const { macbook } = await joinedUnsaved('failing');

  await macbook.tick();
  expect(macbook.values.keybindings).toEqual({ 'app.sidebar': ['Mod+j'] });
});

test('a group’s value turned down on joining stays the group’s until someone changes it', async () => {
  const { tower, macbook } = await joinedUnsaved('invalid');

  macbook.values.keybindings = { 'app.sidebar': ['Mod+k'] };
  await macbook.tick();
  expect(tower.values.keybindings).toEqual({ 'app.sidebar': ['Mod+k'] });
});

test('a value here from before joining never reaches an instance linked through this one', async () => {
  const net = linkNetwork();
  const tower = await net.add(towerUrl, 'Tower', { keybindings: { 'app.sidebar': ['Mod+j'] } });

  const macbook = await net.add(macbookUrl, 'MacBook', {
    keybindings: { 'app.sidebar': ['Mod+b'] },
  });

  const imac = await net.add(imacUrl, 'iMac');

  macbook.invalid = new Set(['keybindings']);
  await macbook.service.join({
    code: (await tower.service.invite({ origin: towerUrl })).code,
    origin: macbookUrl,
  });
  await imac.service.join({
    code: (await macbook.service.invite({ origin: macbookUrl })).code,
    origin: imacUrl,
  });
  expect(imac.values.keybindings).toBeUndefined();

  await tower.tick();
  await imac.tick();
  expect(imac.values.keybindings).toEqual({ 'app.sidebar': ['Mod+j'] });
});

test('a value that can’t be read or saved on joining never replaces the group’s once it can', async () => {
  const net = linkNetwork();
  const tower = await net.add(towerUrl, 'Tower', { keybindings: { 'app.sidebar': ['Mod+j'] } });
  let value: unknown = { 'app.sidebar': ['Mod+b'] };
  let broken = true;

  const check = () => {
    if (broken) throw new Error('The database is locked.');
  };

  const macbook = await net.add(
    macbookUrl,
    'MacBook',
    {},
    {
      keybindings: {
        read: async () => {
          check();

          return value;
        },
        write: async (next) => {
          check();
          value = next;
        },
      },
    },
  );

  const { code } = await tower.service.invite({ origin: towerUrl });

  await expect(macbook.service.join({ code, origin: macbookUrl })).rejects.toThrow('locked');
  broken = false;
  await macbook.tick();

  expect(value).toEqual({ 'app.sidebar': ['Mod+j'] });
  expect(tower.values.keybindings).toEqual({ 'app.sidebar': ['Mod+j'] });
});

test('a password that can’t be saved on joining still keeps sessions signed in once it is', async () => {
  const mac = await ownerProfile('fixture-mac-password');
  const cake = await ownerProfile('fixture-cake-password');

  try {
    await mac.auth.changePassword(mac.local, 'fixture-mac-password', 'fixture-mac-changed');

    const lan = await cake.signIn('fixture-cake-password');
    const net = linkNetwork();
    const leader = await net.add(towerUrl, 'Mac', {}, { password: mac.password });
    let full = true;

    const password: FieldStore = {
      read: cake.password.read,
      write: async (value, replaced) => {
        if (full) throw new Error('The disk is full.');

        await cake.password.write(value, replaced);
      },
    };

    const joining = await net.add(macbookUrl, 'Cake', {}, { password });
    const { code } = await leader.service.invite({ origin: towerUrl });

    await joining.service.join({ code, origin: macbookUrl });
    full = false;
    await joining.tick();

    expect(await cake.password.read()).toEqual(await mac.password.read());
    expect((await cake.auth.session(lan))?.authSource).toBe('password');
  } finally {
    await mac.close();
    await cake.close();
  }
});

test('a bad address doesn’t use up an invite', async () => {
  const { tower } = await linkedTrio();
  const { code } = await tower.service.invite({ origin: towerUrl });
  const { token } = JSON.parse(Buffer.from(code, 'base64url').toString()) as { token: string };

  await expect(tower.service.accept({ token, member: { url: 'not a url' } })).rejects.toThrow(
    'address',
  );

  expect(
    await tower.service.accept({
      token,
      member: {
        url: 'https://pi-other.example.com',
        name: 'Other',
        key: newSigningKeys().publicKey,
      },
    }),
  ).toBeDefined();
});

test('a peer that hangs doesn’t hold up anything else on this instance', async () => {
  const { tower, macbook } = await linkedTrio();
  let release = () => {};

  tower.hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  const round = macbook.tick();

  expect(await macbook.service.invite({ origin: macbookUrl })).toBeDefined();
  release();
  await round;
});

const saved = async (node: LinkedNode) => {
  const row = (await node.row.read()) as { signing: SigningKeys; group: unknown };
  const group = readGroup(row.group);

  if (!group) throw new Error('Not linked.');

  return { signing: row.signing, group, self: { self: node.url, signing: row.signing } };
};

const callerOf = async (node: LinkedNode, name: string): Promise<LinkCaller> => ({
  url: node.url,
  name,
  key: (await saved(node)).signing.publicKey,
});

const members = (node: LinkedNode) => {
  const view = node.service.view();

  return view.linked ? view.members.map((member) => member.url) : [];
};

test("a removed member's calls are refused, replayed or signed afresh, and it can't put itself back", async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const imacKeys = await saved(imac);
  const before = await saved(tower);

  await imac.tick();

  const replayed = tower.received.findLast(({ init }) =>
    String(new Headers(init?.headers).get('x-visor-instance')).includes('imac'),
  );

  const kept = imac.writes;

  tower.values.password = 'hash-after-removal';
  await tower.service.remove({ url: imacUrl });
  expect(imac.service.view()).toEqual({ linked: false });
  expect(imac.writes).toBe(kept);

  expect(receivedCall(tower.service, replayed?.input ?? '', replayed?.init).caller).toBeUndefined();

  const forged = sealGroup(imacKeys.signing, { ...before.group, version: 99 });
  const body = JSON.stringify({ version: LINK_VERSION, group: forged.signed, shared: {} });

  for (const node of [tower, macbook]) {
    const init = {
      method: 'POST',
      headers: signedPost(imacKeys.self, node.url, LINK_SYNC_PATH, body, 5000),
      body,
    };

    expect(receivedCall(node.service, `${node.url}${LINK_SYNC_PATH}`, init).caller).toBeUndefined();
  }

  await macbook.tick();
  expect(members(tower)).toEqual([towerUrl, macbookUrl]);
  expect(members(macbook)).toEqual([towerUrl, macbookUrl]);
});

test('a group the leader did not sign is not taken, even from a member, whatever its version', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const mine = await saved(imac);

  const forged = sealGroup(mine.signing, {
    ...mine.group,
    master: imacUrl,
    members: mine.group.members.filter((member) => member.url !== towerUrl),
    version: Number.MAX_SAFE_INTEGER,
  });

  for (const node of [macbook, tower]) {
    await node.service.receive(
      await callerOf(imac, 'iMac'),
      parseExchange({ version: LINK_VERSION, group: forged.signed, shared: {} }),
    );
  }

  expect(macbook.service.view()).toMatchObject({ master: towerUrl });
  expect(members(macbook)).toEqual([towerUrl, macbookUrl, imacUrl]);
  expect(members(tower)).toEqual([towerUrl, macbookUrl, imacUrl]);
});

test('only the leader changes the group: with it away the others wait, but can still leave', async () => {
  const { tower, imac } = await linkedTrio();

  tower.online = false;
  await expect(imac.service.setMaster({ url: macbookUrl })).rejects.toThrow(
    'Only the leading instance changes the group',
  );
  await expect(imac.service.remove({ url: macbookUrl })).rejects.toThrow(
    'Only the leading instance changes the group',
  );
  expect(members(imac)).toEqual([towerUrl, macbookUrl, imacUrl]);

  await imac.service.remove({ url: imacUrl });
  expect(imac.service.view()).toEqual({ linked: false });
});

test('a member away while the lead changed hands twice follows both, each signed by the last', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  imac.online = false;
  await tower.service.setMaster({ url: macbookUrl });
  await macbook.service.setMaster({ url: towerUrl });
  await tower.service.setMaster({ url: macbookUrl });
  expect(imac.service.view()).toMatchObject({ master: towerUrl });

  imac.online = true;
  await imac.service.linkedNow();
  await imac.tick();
  expect(imac.service.view()).toMatchObject({ master: macbookUrl });
});

test('an instance joins through any member, which asks the leader to add it', async () => {
  const { tower, macbook } = await linkedTrio();
  const { code } = await macbook.service.invite({ origin: macbookUrl });
  const { token } = JSON.parse(Buffer.from(code, 'base64url').toString()) as { token: string };

  const other = {
    url: 'https://pi-other.example.com',
    name: 'Other',
    key: newSigningKeys().publicKey,
  };

  expect(await macbook.service.accept({ token, member: other })).toBeDefined();
  expect(members(tower)).toContain(other.url);
  expect(members(macbook)).toContain(other.url);
});

test("a stamp far ahead of this clock can't hold a setting against later changes, and counts once", async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const from = await callerOf(imac, 'iMac');
  const { group } = await saved(tower);
  const ahead = { name: { value: 'Pinned', at: Number.MAX_SAFE_INTEGER } };
  const written = tower.writes;

  const exchange = { version: LINK_VERSION, group: group.signed, shared: ahead };

  await tower.service.receive(from, parseExchange(exchange));
  await tower.service.receive(from, parseExchange(exchange));
  expect(tower.values.name).toBe('Pinned');
  expect(tower.writes).toBe(written + 1);

  tower.values.name = 'Chell';
  await tower.tick();
  await macbook.tick();
  expect([tower.values.name, macbook.values.name]).toEqual(['Chell', 'Chell']);
});

test('a member behind another address registers one .local name, first come, and none it was not given', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  macbook.host = 'visor-macbook.local';
  imac.host = 'visor-macbook.local';
  await macbook.tick();
  await imac.tick();

  expect(tower.service.memberHost(macbookUrl)).toBe('visor-macbook.local');
  expect(tower.service.memberHost(imacUrl)).toBeUndefined();
});

test('a member that trades now tells the leader its new .local name at once', async () => {
  const { tower, macbook } = await linkedTrio();

  macbook.host = 'visor-macbook.local';
  await macbook.service.trade();
  expect(tower.service.memberHost(macbookUrl)).toBe('visor-macbook.local');

  macbook.host = 'visor-studio.local';
  await macbook.service.trade();
  expect(tower.service.memberHost(macbookUrl)).toBe('visor-studio.local');
});

test("no member names itself the holder of the group's authority, or swaps it", async () => {
  const { tower, macbook } = await linkedTrio();
  const { group } = await saved(tower);

  await tower.service.receive(
    await callerOf(macbook, 'MacBook'),
    parseExchange({
      version: LINK_VERSION,
      group: group.signed,
      shared: {},
      member: { name: 'MacBook', holding: createAuthority('Visor on MacBook').certificate },
    }),
  );

  expect(tower.service.groupAuthority()).toBeUndefined();
});
