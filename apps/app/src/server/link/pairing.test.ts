import { expect, test } from 'bun:test';

import { createAuthority } from '@/server/sharing/authority';

import { inviteCode } from './config';
import { createPairing, matchingCode, type PairingOptions } from './pairing';

const M3 = 'https://visor-m3.local:3141';
const CAKE = 'https://visor-cake.local:3141';
const m3Ca = createAuthority('Visor on Mac M3').certificate;
const cakeCa = createAuthority('Visor on Cake').certificate;
const otherCa = createAuthority('Visor on Mallory').certificate;
const TOKEN = `pil_${'a'.repeat(43)}`;

type Wire = {
  to?: ReturnType<typeof createPairing>;
  tamper?: (body: unknown) => unknown;
  down?: boolean;
};

// Calls go straight to the other side's handler, as its keyed route would pass them on.
const wired = (wire: Wire): typeof fetch =>
  (async (_url: string, init?: RequestInit) => {
    if (wire.down) throw new TypeError('fetch failed');

    const answer = await wire.to?.receive(JSON.parse(String(init?.body)));
    const body = wire.tamper ? wire.tamper(answer?.body) : answer?.body;

    return Response.json(body, { status: answer?.status ?? 500 });
  }) as typeof fetch;

const side = (url: string, ca: string, name: string, wire: Wire, linked = false) => {
  const members: { url: string }[] = [];

  const calls = {
    joined: [] as unknown[][],
    pinned: [] as string[],
    adopted: [] as string[],
    notes: [] as string[],
  };

  const options: PairingOptions = {
    self: async () => ({ url, ca }),
    own: async () => ({ name }),
    holder: async () => undefined,
    found: async () => ({ url: CAKE }),
    link: {
      view: () => ({ linked, members }),
      invite: async ({ origin }) => ({ code: inviteCode(origin, TOKEN) }),
      joinPinned: async (...args) => {
        calls.joined.push(args);
      },
      pin: async (pinned) => {
        calls.pinned.push(pinned);
      },
    },
    adoptGroup: async (holder) => {
      calls.adopted.push(holder);
    },
    notify: (notice) => calls.notes.push(notice.body),
    fetch: wired(wire),
  };

  return { pairing: createPairing(options), calls, members };
};

const pair = () => {
  const toCake: Wire = {};
  const m3 = side(M3, m3Ca, 'Mac M3', toCake);
  const cake = side(CAKE, cakeCa, 'Cake', {});

  toCake.to = cake.pairing;

  return { m3, cake, toCake };
};

test('both sides show the same code, and Cake joins Mac M3 once both owners confirm', async () => {
  const { m3, cake } = pair();
  const started = await m3.pairing.start('0123456789abcdef');
  const prompt = cake.pairing.view().incoming;

  expect(started.outgoing?.code).toMatch(/^\d{6}$/);
  expect(prompt).toMatchObject({ name: 'Mac M3', url: M3, state: 'confirm' });
  expect(prompt?.code).toBe(started.outgoing?.code);
  expect(cake.calls.notes[0]).toContain(prompt?.code?.slice(0, 3) ?? 'no code');

  // Cake's owner confirms first; nothing moves until Mac M3's owner does too.
  await cake.pairing.confirm(prompt?.id ?? '');
  expect(cake.calls.joined).toHaveLength(0);

  expect((await m3.pairing.confirm(started.outgoing?.id ?? '')).outgoing?.state).toBe('waiting');
  expect(m3.calls.pinned).toEqual([cakeCa]);
  expect(cake.calls.joined).toEqual([[inviteCode(M3, TOKEN), CAKE, m3Ca]]);
  expect(cake.calls.adopted).toEqual([M3]);
  expect(cake.pairing.view().incoming?.state).toBe('linked');

  // Mac M3's side reads linked once Cake shows up in its group.
  m3.members.push({ url: CAKE });
  expect(m3.pairing.view().outgoing?.state).toBe('linked');
});

test("the other side's refusal reaches the owner, or why it couldn't be asked", async () => {
  const toLinked: Wire = { to: side(CAKE, cakeCa, 'Cake', {}, true).pairing };

  await expect(
    side(M3, m3Ca, 'Mac M3', toLinked).pairing.start('0123456789abcdef'),
  ).rejects.toThrow('It is linked to a group already. Remove it from that group first.');
  await expect(
    side(M3, m3Ca, 'Mac M3', { ...toLinked, tamper: () => 'unreadable' }).pairing.start(
      '0123456789abcdef',
    ),
  ).rejects.toThrow("visor-cake.local:3141 didn't take the link request.");

  await expect(
    side(M3, m3Ca, 'Mac M3', { down: true }).pairing.start('0123456789abcdef'),
  ).rejects.toThrow("visor-cake.local:3141 isn't answering.");
});

test("a device in between can't make the codes match", async () => {
  const { m3, cake, toCake } = pair();

  // It answers Mac M3 with its own authority in place of Cake's.
  toCake.tamper = (body) =>
    body && typeof body === 'object' && 'ca' in body ? { ...body, ca: otherCa } : body;

  const started = await m3.pairing.start('0123456789abcdef');

  expect(started.outgoing?.code).not.toBe(cake.pairing.view().incoming?.code);
});

test('the code mixes both authorities and both nonces', () => {
  const code = matchingCode(cakeCa, m3Ca, 'a'.repeat(32), 'b'.repeat(32));

  expect(code).toMatch(/^\d{6}$/);
  expect(matchingCode(otherCa, m3Ca, 'a'.repeat(32), 'b'.repeat(32))).not.toBe(code);
  expect(matchingCode(cakeCa, m3Ca, 'c'.repeat(32), 'b'.repeat(32))).not.toBe(code);
});

test("a reveal that doesn't match its commitment ends the request", async () => {
  const cake = side(CAKE, cakeCa, 'Cake', {}).pairing;

  const answer = await cake.receive({
    step: 'request',
    from: { url: M3, name: 'Mac M3' },
    ca: m3Ca,
    commit: 'f'.repeat(64),
  });

  const { id } = answer.body as { id: string };

  expect((await cake.receive({ step: 'reveal', id, nonce: 'a'.repeat(32) })).status).toBe(403);
  expect(cake.view().incoming).toBeUndefined();
});

test('a linked instance, an unreadable step and a flood are refused', async () => {
  const linked = side(CAKE, cakeCa, 'Cake', {}, true).pairing;

  const request = {
    step: 'request',
    from: { url: M3, name: 'Mac M3' },
    ca: m3Ca,
    commit: 'f'.repeat(64),
  };

  expect((await linked.receive(request)).status).toBe(409);
  expect((await linked.receive({ step: 'request', ca: 'not a certificate' })).status).toBe(400);

  const flooded = side(CAKE, cakeCa, 'Cake', {}).pairing;

  const answers = await Promise.all(
    Array.from({ length: 25 }, () => flooded.receive({ step: 'cancel', id: 'a'.repeat(32) })),
  );

  expect(answers.filter((answer) => answer.status === 429)).toHaveLength(5);
});

test("an invite to anywhere but the instance that asked isn't followed", async () => {
  const { m3, cake } = pair();
  const started = await m3.pairing.start('0123456789abcdef');
  const prompt = cake.pairing.view().incoming;

  await cake.pairing.confirm(prompt?.id ?? '');
  await cake.pairing.receive({
    step: 'confirm',
    id: started.outgoing?.id,
    invite: inviteCode('https://elsewhere.local:3141', TOKEN),
    holder: M3,
  });

  expect(cake.calls.joined).toHaveLength(0);
  expect(cake.pairing.view().incoming).toMatchObject({ state: 'failed' });
});
