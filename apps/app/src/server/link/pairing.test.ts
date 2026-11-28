import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';

import { plainFingerprint } from '@visor/shared/certificates';
import { LINK_VERSION } from '@visor/shared/link';

import { certificateFingerprint, createAuthority } from '~/server/sharing/authority';

import { inviteCode } from './config';
import { createPairing, matchingCode, type PairingOptions } from './pairing';
import { UNCONSTRAINED_AUTHORITY } from './unconstrained-authority.fixture';

const LAB = 'https://visor-lab.local:3141';
const STUDIO = 'https://visor-studio.local:3141';
const labCa = createAuthority('Visor on Lab Mac').certificate;
const studioCa = createAuthority('Visor on Studio').certificate;
const otherCa = createAuthority('Visor on Mallory').certificate;
const TOKEN = `pil_${'a'.repeat(43)}`;

const ROW = {
  id: '0123456789abcdef',
  ca: plainFingerprint(certificateFingerprint(studioCa)),
  url: STUDIO,
};

type Wire = {
  to?: ReturnType<typeof createPairing>;
  /** Changes a step on its way there, as a device in between could. */
  rewrite?: (step: Record<string, unknown>) => unknown;
  tamper?: (body: unknown) => unknown;
  down?: boolean;
  /** Takes each step and answers it went well, as a peer that never passes it on would. */
  drop?: boolean;
  /** Each step sent, with the TLS it was sent under. */
  sent?: { step: unknown; tls: BunFetchRequestInit['tls'] }[];
  /** Where each step went. */
  urls?: string[];
};

// Calls go straight to the other side's handler, as its keyed route would pass them on.
const wired = (wire: Wire, client: string): typeof fetch =>
  (async (to: string, init?: BunFetchRequestInit) => {
    if (wire.down) throw new TypeError('fetch failed');

    wire.urls?.push(new URL(to).origin);

    const step = JSON.parse(String(init?.body)) as Record<string, unknown>;

    wire.sent?.push({ step: step.step, tls: init?.tls });

    if (wire.drop) return Response.json({ ok: true });

    const answer = await wire.to?.receive(wire.rewrite ? wire.rewrite(step) : step, client);
    const body = wire.tamper ? wire.tamper(answer?.body) : answer?.body;

    return Response.json(body, { status: answer?.status ?? 500 });
  }) as typeof fetch;

type Own = Awaited<ReturnType<PairingOptions['own']>>;

const side = (
  url: string,
  ca: string,
  own: string | Own,
  wire: Wire,
  linked = false,
  local?: string,
) => {
  const members: { url: string }[] = [];

  const calls = {
    joined: [] as unknown[][],
    pinned: [] as string[],
    adopted: [] as string[],
    notes: [] as { body: string; tag: string }[],
  };

  const options: PairingOptions = {
    self: async () => ({ url, ca }),
    own: async () => (typeof own === 'string' ? { name: own } : own),
    holder: async () => undefined,
    found: async (row) => ({ url: row.url, ca: row.ca, ...(local ? { local } : {}) }),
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
    notify: ({ body, tag }) => calls.notes.push({ body, tag }),
    fetch: wired(wire, url),
  };

  return { pairing: createPairing(options), calls, members };
};

const pair = () => {
  const toStudio: Wire = { sent: [] };
  const toLab: Wire = { sent: [] };
  const lab = side(LAB, labCa, { name: 'Lab Mac', icon: 'apple' }, toStudio);
  const studio = side(STUDIO, studioCa, { name: 'Studio', icon: 'linux' }, toLab);

  toStudio.to = studio.pairing;
  toLab.to = lab.pairing;

  return { lab, studio, toStudio, toLab };
};

// Lab Mac answers Studio's note that it was answered at once and settles after, as over HTTP.
const settled = async (done: () => boolean) => {
  for (let turn = 0; turn < 100 && !done(); turn += 1) await Bun.sleep(1);

  expect(done()).toBe(true);
};

// The request the owner approves: the one showing the code the Visor they picked shows.
const shown = (pairing: ReturnType<typeof createPairing>, code: string | undefined) =>
  pairing.view().incoming.find((item) => item.code === code)?.id ?? '';

const request = (from = LAB, name = 'Lab Mac') => ({
  step: 'request',
  from: { url: from, name },
  ca: labCa,
  commit: 'f'.repeat(64),
  version: LINK_VERSION,
});

test("a Visor behind its owner's own address is asked at its .local name and joins by the address it goes by", async () => {
  const PROXY = 'https://studio.home.example';
  const row = { ...ROW, url: PROXY };

  const linking = (studioGoesBy: string) => {
    const toStudio: Wire = { sent: [], urls: [] };
    const toLab: Wire = {};
    const lab = side(LAB, labCa, 'Lab Mac', toStudio, false, STUDIO);
    const studio = side(studioGoesBy, studioCa, 'Studio', toLab);

    toStudio.to = studio.pairing;
    toLab.to = lab.pairing;

    return { lab, studio, toStudio };
  };

  const { lab, studio, toStudio } = linking(PROXY);
  const started = await lab.pairing.start(row);

  expect(started.outgoing?.url).toBe(PROXY);
  await studio.pairing.approve(started.outgoing?.id ?? '');
  await lab.pairing.match(started.outgoing?.id ?? '');
  await settled(() => studio.calls.joined.length > 0);

  expect(studio.calls.joined).toEqual([[inviteCode(LAB, TOKEN), PROXY, labCa]]);
  // Every step went to the name its authority vouches for, all but the first pinned to it.
  expect(new Set(toStudio.urls)).toEqual(new Set([STUDIO]));
  expect(toStudio.sent?.slice(1).map((step) => step.tls)).toEqual(
    toStudio.sent?.slice(1).map(() => ({ ca: [studioCa] })),
  );
  lab.members.push({ url: PROXY });
  expect(lab.pairing.view().outgoing?.state).toBe('linked');

  // An advert naming an address the Visor doesn't go by shows a code that Visor never shows.
  const forged = linking(STUDIO);
  const shown = await forged.lab.pairing.start(row);

  expect(forged.studio.pairing.view().incoming[0]?.code).not.toBe(shown.outgoing?.code);
});

test('two Visors behind their own addresses link by those, and the asker hears of the approval at its own', async () => {
  const LAB_PROXY = 'https://visor-lab.local.home.example';
  const STUDIO_PROXY = 'https://visor-studio.local.home.example';
  const toStudio: Wire = { urls: [] };
  const toLab: Wire = { sent: [], urls: [] };
  const lab = side(LAB_PROXY, labCa, 'Lab Mac', toStudio, false, STUDIO);
  const studio = side(STUDIO_PROXY, studioCa, 'Studio', toLab);

  toStudio.to = studio.pairing;
  toLab.to = lab.pairing;

  const started = await lab.pairing.start({ ...ROW, url: STUDIO_PROXY });
  const id = started.outgoing?.id ?? '';

  expect(studio.pairing.view().incoming).toMatchObject([
    { url: LAB_PROXY, code: started.outgoing?.code },
  ]);
  await studio.pairing.approve(id);
  await lab.pairing.match(id);
  await settled(() => studio.calls.joined.length > 0);

  expect(studio.calls.joined).toEqual([[inviteCode(LAB_PROXY, TOKEN), STUDIO_PROXY, labCa]]);
  expect(new Set(toStudio.urls)).toEqual(new Set([STUDIO]));
  // A proxy's certificate is from no authority of Visor's, so the note to it can't be pinned.
  expect(toLab.urls).toEqual([LAB_PROXY]);
  expect(toLab.sent).toEqual([{ step: 'answered', tls: { rejectUnauthorized: false } }]);
});

test('Studio joins Lab Mac once its owner confirms the code both show on both, Studio first', async () => {
  const { lab, studio, toStudio, toLab } = pair();
  const started = await lab.pairing.start(ROW);
  const code = started.outgoing?.code ?? '';
  const id = started.outgoing?.id ?? '';

  expect(code).toMatch(/^\d{6}$/);
  // Each side shows the other's badge, as its Nearby row does, and the same code.
  expect(started.outgoing).toMatchObject({ name: 'Studio', icon: 'linux', state: 'confirm' });
  expect(studio.pairing.view().incoming).toEqual([
    { id, name: 'Lab Mac', icon: 'apple', url: LAB, code, state: 'confirm' },
  ]);
  expect(studio.calls.notes).toEqual([
    {
      body: `Code ${code}. Approve it in Visor if Lab Mac shows the same code.`,
      tag: 'link request',
    },
  ]);

  // Approved on Studio alone, nothing goes out: Lab Mac's owner hasn't confirmed the code.
  expect((await studio.pairing.approve(id)).incoming[0]?.state).toBe('waiting');
  await settled(() => toStudio.sent?.at(-1)?.step === 'check');
  expect(lab.pairing.view().outgoing?.state).toBe('confirm');
  expect(lab.calls.pinned).toEqual([]);

  expect((await lab.pairing.match(id)).outgoing?.state).toBe('waiting');
  await settled(() => studio.pairing.view().incoming[0]?.state === 'linked');
  expect(lab.calls.pinned).toEqual([studioCa]);
  expect(studio.calls.joined).toEqual([[inviteCode(LAB, TOKEN), STUDIO, labCa]]);
  expect(studio.calls.adopted).toEqual([LAB]);

  lab.members.push({ url: STUDIO });
  expect(lab.pairing.view().outgoing?.state).toBe('linked');

  // Only the first step goes out unpinned; every later one trusts only the authority it answered.
  expect(toStudio.sent).toEqual([
    { step: 'request', tls: { rejectUnauthorized: false } },
    { step: 'reveal', tls: { ca: [studioCa] } },
    { step: 'check', tls: { ca: [studioCa] } },
    { step: 'check', tls: { ca: [studioCa] } },
    { step: 'confirm', tls: { ca: [studioCa] } },
  ]);
  expect(toLab.sent).toEqual([{ step: 'answered', tls: { rejectUnauthorized: false } }]);
});

test('Lab Mac confirming first waits for Studio, which finishes it when approved', async () => {
  const { lab, studio } = pair();
  const started = await lab.pairing.start(ROW);
  const id = started.outgoing?.id ?? '';

  await lab.pairing.match(id);
  expect(studio.calls.joined).toHaveLength(0);
  expect(lab.pairing.view().outgoing?.state).toBe('waiting');

  await studio.pairing.approve(id);
  await settled(() => studio.pairing.view().incoming[0]?.state === 'linked');
  expect(studio.calls.joined).toEqual([[inviteCode(LAB, TOKEN), STUDIO, labCa]]);
});

test('cancelling on Lab Mac ends it on Studio too', async () => {
  const { lab, studio } = pair();
  const started = await lab.pairing.start(ROW);
  const id = started.outgoing?.id ?? '';

  await lab.pairing.cancel(id);
  expect(studio.pairing.view().incoming).toEqual([]);
  await expect(studio.pairing.approve(id)).rejects.toThrow('That link request has ended.');
  await expect(lab.pairing.match(id)).rejects.toThrow('That link request has ended.');
});

test("Lab Mac takes only Studio's own word that it was approved, asked pinned to Studio", async () => {
  const { lab, studio, toStudio } = pair();
  const started = await lab.pairing.start(ROW);
  const id = started.outgoing?.id ?? '';

  // Anyone may say it was answered; Lab Mac asks Studio, which hasn't been, so no invite goes out.
  expect((await lab.pairing.receive({ step: 'answered', id }, 'mallory')).status).toBe(200);
  await settled(() => toStudio.sent?.at(-1)?.step === 'check');
  await Bun.sleep(5);
  expect(lab.pairing.view().outgoing?.state).toBe('confirm');
  expect(studio.calls.joined).toHaveLength(0);
  expect(
    (await lab.pairing.receive({ step: 'answered', id: 'a'.repeat(32) }, 'mallory')).status,
  ).toBe(404);
});

test('an approval Lab Mac never hears of still finishes once its owner confirms the code there', async () => {
  const { lab, studio, toLab } = pair();
  const started = await lab.pairing.start(ROW);
  const id = started.outgoing?.id ?? '';

  toLab.down = true;
  expect((await studio.pairing.approve(id)).incoming[0]).toMatchObject({
    state: 'waiting',
    error: "Lab Mac couldn't be reached yet. Press Codes match on it to finish.",
  });
  expect(studio.calls.joined).toHaveLength(0);

  await lab.pairing.match(id);
  await settled(() => studio.pairing.view().incoming[0]?.state === 'linked');
});

test('denying ends it on both sides, and it cannot be approved after', async () => {
  const { lab, studio } = pair();
  const started = await lab.pairing.start(ROW);
  const id = started.outgoing?.id ?? '';

  expect((await studio.pairing.deny(id)).incoming).toEqual([]);
  await settled(() => lab.pairing.view().outgoing?.state === 'failed');
  expect(lab.pairing.view().outgoing).toMatchObject({
    state: 'failed',
    error: 'Studio turned it down.',
  });
  await expect(studio.pairing.approve(id)).rejects.toThrow('That link request has ended.');
  expect(lab.calls.pinned).toHaveLength(0);
  expect(studio.calls.joined).toHaveLength(0);
});

test('a request past its three minutes cannot be approved', async () => {
  let clock = 1_000;
  const toStudio: Wire = {};
  const toLab: Wire = {};
  const lab = side(LAB, labCa, 'Lab Mac', toStudio);

  const studio = createPairing({
    ...optionsOf(STUDIO, studioCa),
    fetch: wired(toLab, STUDIO),
    now: () => clock,
  });

  toStudio.to = studio;
  toLab.to = lab.pairing;

  const started = await lab.pairing.start(ROW);

  clock += 3 * 60_000;
  await expect(studio.approve(started.outgoing?.id ?? '')).rejects.toThrow(
    'That link request has ended.',
  );
  expect(lab.calls.pinned).toHaveLength(0);
});

test('an authority with a second certificate after it is refused, in a request or its answer', async () => {
  const { lab, studio, toStudio } = pair();

  toStudio.tamper = (body) => ({ ...(body as object), ca: `${studioCa}${otherCa}` });

  await expect(lab.pairing.start(ROW)).rejects.toThrow();
  expect(toStudio.sent?.map(({ step }) => step)).toEqual(['request']);

  expect(
    (await studio.pairing.receive({ ...request(), ca: `${labCa}${otherCa}` }, 'lab')).status,
  ).toBe(400);
});

test("the other side's refusal reaches the owner, or why it couldn't be asked", async () => {
  const linked = side(STUDIO, studioCa, 'Studio', {}, true).pairing;

  const toLinked: Wire = { to: linked };

  await expect(side(LAB, labCa, 'Lab Mac', toLinked).pairing.start(ROW)).rejects.toThrow(
    'It is linked to a group already. Remove it from that group first.',
  );
  await expect(
    side(LAB, labCa, 'Lab Mac', { ...toLinked, tamper: () => 'unreadable' }).pairing.start(ROW),
  ).rejects.toThrow("visor-studio.local:3141 didn't take the link request.");

  await expect(side(LAB, labCa, 'Lab Mac', { down: true }).pairing.start(ROW)).rejects.toThrow(
    "visor-studio.local:3141 isn't answering.",
  );
});

test('an older Visor asking is told to update itself, and a newer one that this one is older', async () => {
  const studio = createPairing(optionsOf(STUDIO, studioCa));
  const { version: _version, ...older } = request();

  expect(await studio.receive(older, 'lab')).toMatchObject({
    status: 409,
    body: { error: 'Update this Visor to link with Studio.' },
  });
  expect(await studio.receive({ ...request(), version: LINK_VERSION + 1 }, 'lab')).toMatchObject({
    status: 409,
    body: { error: 'Studio runs an older Visor. Update it to link with it.' },
  });
  expect((await studio.receive(request(), 'lab')).status).toBe(200);
});

test('Lab Mac hears when the Visor it asks is older, before anything is shown', async () => {
  const { lab, toStudio } = pair();

  toStudio.tamper = (body) => ({ ...(body as object), version: LINK_VERSION - 1 });

  await expect(lab.pairing.start(ROW)).rejects.toThrow(
    'Studio runs an older Visor. Update it to link with it.',
  );
  expect(lab.pairing.view().outgoing).toBeUndefined();
});

const optionsOf = (url: string, ca: string): PairingOptions => ({
  self: async () => ({ url, ca }),
  own: async () => ({ name: 'Studio' }),
  holder: async () => undefined,
  found: async () => undefined,
  link: {
    view: () => ({ linked: false }),
    invite: async () => ({ code: '' }),
    joinPinned: async () => {},
    pin: async () => {},
  },
  adoptGroup: async () => {},
  notify: () => {},
});

test("a device in between that swaps an authority can't make the code match", async () => {
  const { lab, studio, toStudio } = pair();

  toStudio.rewrite = (step) => (step.step === 'request' ? { ...step, ca: otherCa } : step);

  const started = await lab.pairing.start(ROW);

  expect(studio.pairing.view().incoming[0]?.code).not.toBe(started.outgoing?.code);
});

test('a request whose from.url was rewritten yields a different code on each side', async () => {
  const { lab, studio, toStudio } = pair();

  toStudio.rewrite = (step) =>
    step.step === 'request'
      ? { ...step, from: { url: 'https://mallory.example.com', name: 'Lab Mac' } }
      : step;

  const started = await lab.pairing.start(ROW);

  const [asking] = studio.pairing.view().incoming;

  expect(asking?.url).toBe('https://mallory.example.com');
  expect(asking?.code).not.toBe(started.outgoing?.code);

  // Owners confirming anyway still send nobody to Mallory: Lab Mac's invite isn't from there.
  await studio.pairing.approve(asking?.id ?? '');
  await lab.pairing.match(started.outgoing?.id ?? '');
  await settled(() => studio.pairing.view().incoming[0]?.state === 'failed');
  expect(studio.calls.joined).toHaveLength(0);
});

test('the code mixes both authorities, both nonces, both addresses and the holder', () => {
  const transcript = {
    responderCa: studioCa,
    initiatorCa: labCa,
    initiatorNonce: 'a'.repeat(32),
    responderNonce: 'b'.repeat(32),
    initiator: LAB,
    responder: STUDIO,
  };

  const code = matchingCode(transcript);

  const changed = [
    { responderCa: otherCa },
    { initiatorCa: otherCa },
    { initiatorNonce: 'c'.repeat(32) },
    { responderNonce: 'c'.repeat(32) },
    { initiator: 'https://mallory.example.com' },
    { responder: 'https://mallory.example.com' },
    { holder: 'https://mallory.example.com' },
  ].map((change) => matchingCode({ ...transcript, ...change }));

  expect(code).toMatch(/^\d{6}$/);
  expect(changed).not.toContain(code);
});

test("a reveal that doesn't match its commitment ends the request", async () => {
  const studio = side(STUDIO, studioCa, 'Studio', {}).pairing;

  const answer = await studio.receive(request(), 'lab');
  const { id } = answer.body as { id: string };

  expect((await studio.receive({ step: 'reveal', id, nonce: 'a'.repeat(32) }, 'lab')).status).toBe(
    403,
  );
  expect(studio.view().incoming).toEqual([]);
});

test('a linked instance, an unreadable step and an authority that could vouch for any site are refused', async () => {
  const linked = side(STUDIO, studioCa, 'Studio', {}, true).pairing;

  expect((await linked.receive(request(), 'lab')).status).toBe(409);
  expect((await linked.receive({ step: 'request', ca: 'not a certificate' }, 'lab')).status).toBe(
    400,
  );

  const studio = side(STUDIO, studioCa, 'Studio', {}).pairing;

  expect((await studio.receive({ ...request(), ca: UNCONSTRAINED_AUTHORITY }, 'lab')).status).toBe(
    400,
  );
});

test('one client flooding is turned away without costing another its turn', async () => {
  const studio = side(STUDIO, studioCa, 'Studio', {}).pairing;
  const cancel = { step: 'cancel', id: 'a'.repeat(32) };

  const answers = await Promise.all(
    Array.from({ length: 25 }, () => studio.receive(cancel, '10.0.1.66')),
  );

  expect(answers.filter((answer) => answer.status === 429)).toHaveLength(15);
  expect((await studio.receive(cancel, '10.0.1.20')).status).toBe(404);
});

test('one request waits at a time: another Visor is turned away, and the same one asking again takes its place', async () => {
  const { lab, studio } = pair();
  const nonce = 'a'.repeat(32);
  const commit = createHash('sha256').update(nonce).digest('hex');

  const ask = async (client: string, host: string) => {
    const answer = await studio.pairing.receive(
      { ...request(`https://${host}.local:3141`, 'Lab Mac'), commit },
      client,
    );

    if (answer.status === 200)
      await studio.pairing.receive(
        { step: 'reveal', id: (answer.body as { id: string }).id, nonce },
        client,
      );

    return answer;
  };

  expect((await ask('10.0.1.66', 'visor-one')).status).toBe(200);
  expect((await ask('10.0.1.66', 'visor-two')).status).toBe(200);
  expect(await ask('10.0.1.67', 'visor-three')).toMatchObject({
    status: 429,
    body: { error: 'Another Visor is asking to link. Try again in a few minutes.' },
  });
  expect(studio.pairing.view().incoming.map((item) => item.url)).toEqual([
    'https://visor-two.local:3141',
  ]);
  await expect(lab.pairing.start(ROW)).rejects.toThrow('Another Visor is asking to link.');

  // Once the owner turns it down, the real one gets its turn.
  await studio.pairing.deny(studio.pairing.view().incoming[0]?.id ?? '');

  const started = await lab.pairing.start(ROW);

  expect(
    (await studio.pairing.approve(shown(studio.pairing, started.outgoing?.code))).incoming,
  ).toMatchObject([{ url: LAB, state: 'waiting' }]);
  // However many asked, the owner was told at most twice a minute, under one tag.
  expect(new Set(studio.calls.notes.map((note) => note.tag))).toEqual(new Set(['link request']));
});

test("an invite to anywhere but the instance that asked isn't followed", async () => {
  const { lab, studio, toLab } = pair();
  const started = await lab.pairing.start(ROW);

  toLab.drop = true;
  await studio.pairing.approve(started.outgoing?.id ?? '');
  await studio.pairing.receive(
    {
      step: 'confirm',
      id: started.outgoing?.id,
      invite: inviteCode('https://elsewhere.local:3141', TOKEN),
    },
    'lab',
  );

  expect(studio.calls.joined).toHaveLength(0);
  expect(studio.pairing.view().incoming[0]).toMatchObject({ state: 'failed' });
});

test("the holder of the initiator's group is the one asked for the group's certificate", async () => {
  const toStudio: Wire = {};
  const toLab: Wire = {};
  const HOLDER = 'https://visor-tower.local:3141';
  const studio = side(STUDIO, studioCa, 'Studio', toLab);

  const lab = createPairing({
    ...optionsOf(LAB, labCa),
    holder: async () => HOLDER,
    found: async (row) => ({ url: row.url, ca: row.ca }),
    link: {
      view: () => ({ linked: true, members: [] }),
      invite: async ({ origin }) => ({ code: inviteCode(origin, TOKEN) }),
      joinPinned: async () => {},
      pin: async () => {},
    },
    fetch: wired(toStudio, LAB),
  });

  toStudio.to = studio.pairing;
  toLab.to = lab;

  const started = await lab.start(ROW);

  await studio.pairing.approve(started.outgoing?.id ?? '');
  await lab.match(started.outgoing?.id ?? '');
  await settled(() => studio.calls.adopted.length > 0);

  expect(studio.calls.adopted).toEqual([HOLDER]);
});
