import { expect, test } from 'bun:test';

import { createAuthority } from '@/server/sharing/authority';

import { inviteCode } from './config';
import { createPairing, matchingCode, type PairingOptions } from './pairing';

const LAB = 'https://visor-lab.local:3141';
const STUDIO = 'https://visor-studio.local:3141';
const labCa = createAuthority('Visor on Lab Mac').certificate;
const studioCa = createAuthority('Visor on Studio').certificate;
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
    found: async () => ({ url: STUDIO }),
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
  const toStudio: Wire = {};
  const lab = side(LAB, labCa, 'Lab Mac', toStudio);
  const studio = side(STUDIO, studioCa, 'Studio', {});

  toStudio.to = studio.pairing;

  return { lab, studio, toStudio };
};

test('both sides show the same code, and Studio joins Lab Mac once both owners confirm', async () => {
  const { lab, studio } = pair();
  const started = await lab.pairing.start('0123456789abcdef');
  const prompt = studio.pairing.view().incoming;

  expect(started.outgoing?.code).toMatch(/^\d{6}$/);
  expect(prompt).toMatchObject({ name: 'Lab Mac', url: LAB, state: 'confirm' });
  expect(prompt?.code).toBe(started.outgoing?.code);
  expect(studio.calls.notes[0]).toContain(prompt?.code?.slice(0, 3) ?? 'no code');

  // Studio's owner confirms first; nothing moves until Lab Mac's owner does too.
  await studio.pairing.confirm(prompt?.id ?? '');
  expect(studio.calls.joined).toHaveLength(0);

  expect((await lab.pairing.confirm(started.outgoing?.id ?? '')).outgoing?.state).toBe('waiting');
  expect(lab.calls.pinned).toEqual([studioCa]);
  expect(studio.calls.joined).toEqual([[inviteCode(LAB, TOKEN), STUDIO, labCa]]);
  expect(studio.calls.adopted).toEqual([LAB]);
  expect(studio.pairing.view().incoming?.state).toBe('linked');

  // Lab Mac's side reads linked once Studio shows up in its group.
  lab.members.push({ url: STUDIO });
  expect(lab.pairing.view().outgoing?.state).toBe('linked');
});

test("the other side's refusal reaches the owner, or why it couldn't be asked", async () => {
  const toLinked: Wire = { to: side(STUDIO, studioCa, 'Studio', {}, true).pairing };

  await expect(
    side(LAB, labCa, 'Lab Mac', toLinked).pairing.start('0123456789abcdef'),
  ).rejects.toThrow('It is linked to a group already. Remove it from that group first.');
  await expect(
    side(LAB, labCa, 'Lab Mac', { ...toLinked, tamper: () => 'unreadable' }).pairing.start(
      '0123456789abcdef',
    ),
  ).rejects.toThrow("visor-studio.local:3141 didn't take the link request.");

  await expect(
    side(LAB, labCa, 'Lab Mac', { down: true }).pairing.start('0123456789abcdef'),
  ).rejects.toThrow("visor-studio.local:3141 isn't answering.");
});

test("a device in between can't make the codes match", async () => {
  const { lab, studio, toStudio } = pair();

  // It answers Lab Mac with its own authority in place of Studio's.
  toStudio.tamper = (body) =>
    body && typeof body === 'object' && 'ca' in body ? { ...body, ca: otherCa } : body;

  const started = await lab.pairing.start('0123456789abcdef');

  expect(started.outgoing?.code).not.toBe(studio.pairing.view().incoming?.code);
});

test('the code mixes both authorities and both nonces', () => {
  const code = matchingCode(studioCa, labCa, 'a'.repeat(32), 'b'.repeat(32));

  expect(code).toMatch(/^\d{6}$/);
  expect(matchingCode(otherCa, labCa, 'a'.repeat(32), 'b'.repeat(32))).not.toBe(code);
  expect(matchingCode(studioCa, labCa, 'c'.repeat(32), 'b'.repeat(32))).not.toBe(code);
});

test("a reveal that doesn't match its commitment ends the request", async () => {
  const studio = side(STUDIO, studioCa, 'Studio', {}).pairing;

  const answer = await studio.receive({
    step: 'request',
    from: { url: LAB, name: 'Lab Mac' },
    ca: labCa,
    commit: 'f'.repeat(64),
  });

  const { id } = answer.body as { id: string };

  expect((await studio.receive({ step: 'reveal', id, nonce: 'a'.repeat(32) })).status).toBe(403);
  expect(studio.view().incoming).toBeUndefined();
});

test('a linked instance, an unreadable step and a flood are refused', async () => {
  const linked = side(STUDIO, studioCa, 'Studio', {}, true).pairing;

  const request = {
    step: 'request',
    from: { url: LAB, name: 'Lab Mac' },
    ca: labCa,
    commit: 'f'.repeat(64),
  };

  expect((await linked.receive(request)).status).toBe(409);
  expect((await linked.receive({ step: 'request', ca: 'not a certificate' })).status).toBe(400);

  const flooded = side(STUDIO, studioCa, 'Studio', {}).pairing;

  const answers = await Promise.all(
    Array.from({ length: 25 }, () => flooded.receive({ step: 'cancel', id: 'a'.repeat(32) })),
  );

  expect(answers.filter((answer) => answer.status === 429)).toHaveLength(5);
});

test("an invite to anywhere but the instance that asked isn't followed", async () => {
  const { lab, studio } = pair();
  const started = await lab.pairing.start('0123456789abcdef');
  const prompt = studio.pairing.view().incoming;

  await studio.pairing.confirm(prompt?.id ?? '');
  await studio.pairing.receive({
    step: 'confirm',
    id: started.outgoing?.id,
    invite: inviteCode('https://elsewhere.local:3141', TOKEN),
    holder: LAB,
  });

  expect(studio.calls.joined).toHaveLength(0);
  expect(studio.pairing.view().incoming).toMatchObject({ state: 'failed' });
});
