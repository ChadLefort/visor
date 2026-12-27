import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';

import { LINK_VERSION } from '@visor/shared/link/link';
import { plainFingerprint } from '@visor/shared/sharing/certificates';
import { eventually } from '@visor/testing/eventually.fixture';

import { certificateFingerprint, createAuthority } from '~/server/sharing/authority';

import { inviteCode } from './config';
import { createPairing } from './pairing';
import type { PairingOptions } from './pairing';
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
  rewrite?: (step: Record<string, unknown>) => unknown;
  tamper?: (body: unknown) => unknown;
  down?: boolean;
  drop?: boolean;
  sent?: { step: unknown; tls: BunFetchRequestInit['tls'] }[];
  urls?: string[];
};

const wired = (wire: Wire, client: string): typeof fetch =>
  (async (to: string, init?: BunFetchRequestInit) => {
    if (wire.down) throw new TypeError('fetch failed');

    wire.urls?.push(new URL(to).origin);

    const step = JSON.parse(typeof init?.body === 'string' ? init.body : '') as Record<
      string,
      unknown
    >;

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
  now?: () => number,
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
    notify: async ({ body, tag }) => {
      calls.notes.push({ body, tag });
    },
    fetch: wired(wire, url),
    ...(now ? { now } : {}),
  };

  return { pairing: createPairing(options), calls, members };
};

const pair = (linked: { lab?: boolean; studio?: boolean } = {}, now?: () => number) => {
  const toStudio: Wire = { sent: [] };
  const toLab: Wire = { sent: [] };
  const labMac = { name: 'Lab Mac', icon: 'apple' } as const;
  const tower = { name: 'Studio', icon: 'linux' } as const;
  const lab = side(LAB, labCa, labMac, toStudio, linked.lab, undefined, now);
  const studio = side(STUDIO, studioCa, tower, toLab, linked.studio, undefined, now);

  toStudio.to = studio.pairing;
  toLab.to = lab.pairing;

  return { lab, studio, toStudio, toLab };
};

const settled = (done: () => boolean) => eventually(done, { interval: 1 });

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
  expect(new Set(toStudio.urls)).toEqual(new Set([STUDIO]));
  expect(toStudio.sent?.slice(1).map((step) => step.tls)).toEqual(
    toStudio.sent?.slice(1).map(() => ({ ca: [studioCa] })),
  );
  lab.members.push({ url: PROXY });
  expect(lab.pairing.view().outgoing?.state).toBe('linked');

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
  expect(toLab.urls).toEqual([LAB_PROXY]);
  expect(toLab.sent).toEqual([{ step: 'answered', tls: { rejectUnauthorized: false } }]);
});

test('Studio joins Lab Mac once its owner confirms the code both show on both, Studio first', async () => {
  const { lab, studio, toStudio, toLab } = pair();
  const started = await lab.pairing.start(ROW);
  const code = started.outgoing?.code ?? '';
  const id = started.outgoing?.id ?? '';

  expect(code).toMatch(/^\d{6}$/);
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

  expect(toStudio.sent).toEqual([
    { step: 'request', tls: { rejectUnauthorized: false } },
    { step: 'reveal', tls: { ca: [studioCa] } },
    { step: 'check', tls: { ca: [studioCa] } },
    { step: 'check', tls: { ca: [studioCa] } },
    { step: 'confirm', tls: { ca: [studioCa] } },
  ]);
  expect(toLab.sent).toEqual([{ step: 'answered', tls: { rejectUnauthorized: false } }]);
});

test('Lab Mac joins the group Studio is in, once both owners confirm the code', async () => {
  const { lab, studio, toStudio } = pair({ studio: true });
  const started = await lab.pairing.start(ROW);
  const code = started.outgoing?.code ?? '';
  const id = started.outgoing?.id ?? '';

  expect(started.outgoing).toMatchObject({ name: 'Studio', state: 'confirm', toJoin: true });
  expect(studio.pairing.view().incoming).toMatchObject([
    { name: 'Lab Mac', code, state: 'confirm', toJoin: true },
  ]);

  studio.members.push({ url: LAB });
  expect((await studio.pairing.approve(id)).incoming[0]?.state).toBe('waiting');
  await settled(() => toStudio.sent?.at(-1)?.step === 'check');
  expect(studio.calls.pinned).toEqual([]);
  expect(lab.calls.joined).toEqual([]);

  expect((await lab.pairing.match(id)).outgoing?.state).toBe('linked');
  expect(lab.calls.joined).toEqual([[inviteCode(STUDIO, TOKEN), LAB, studioCa]]);
  expect(lab.calls.adopted).toEqual([STUDIO]);
  expect(studio.calls.pinned).toEqual([labCa]);
  expect(studio.calls.joined).toEqual([]);
  expect(toStudio.sent?.at(-1)).toEqual({ step: 'join', tls: { ca: [studioCa] } });
  expect(studio.pairing.view().incoming[0]?.state).toBe('linked');
});

test('the group’s invite goes out once, after its owner approves and to who holds the number the asker kept to itself', async () => {
  const { lab, studio, toStudio } = pair({ studio: true });
  const kept: string[] = [];

  toStudio.rewrite = (step) => {
    if (step.step === 'reveal') kept.push(String(step.nonce));

    return step;
  };

  const started = await lab.pairing.start(ROW);
  const id = started.outgoing?.id ?? '';
  const join = (nonce = '') => studio.pairing.receive({ step: 'join', id, nonce }, 'mallory');

  expect(await join(kept[0])).toMatchObject({ status: 409 });
  await studio.pairing.approve(id);
  expect(await join('a'.repeat(32))).toEqual({
    status: 403,
    body: { error: "The link request didn't check out." },
  });
  expect(studio.calls.pinned).toEqual([]);
  expect((await studio.pairing.receive({ step: 'check', id }, 'mallory')).body).toEqual({
    answer: 'approved',
  });

  const answers = await Promise.all([join(kept[0]), join(kept[0])]);

  expect(answers).toMatchObject([
    { status: 200, body: { invite: expect.any(String) } },
    { status: 409, body: { error: 'Start the link again.' } },
  ]);
});

test('a Visor in a group follows no invite into another, and one outside it hands none out', async () => {
  const steps = (id: string) => [
    { step: 'confirm', id, invite: inviteCode(LAB, TOKEN) },
    { step: 'join', id, nonce: 'a'.repeat(32) },
  ];

  for (const linked of [true, false]) {
    const { lab, studio, toLab } = pair({ studio: linked });
    const id = (await lab.pairing.start(ROW)).outgoing?.id ?? '';
    const wrong = steps(id)[linked ? 0 : 1];

    toLab.drop = true;
    await studio.pairing.approve(id);
    expect(await studio.pairing.receive(wrong, 'lab')).toEqual({
      status: 409,
      body: { error: 'Start the link again.' },
    });
    expect(studio.calls.joined).toEqual([]);
    expect(studio.calls.pinned).toEqual([]);
  }
});

test('an invite to another group than the one asked ends the link', async () => {
  const { lab, studio, toStudio } = pair({ studio: true });
  const id = (await lab.pairing.start(ROW)).outgoing?.id ?? '';

  toStudio.tamper = (body) =>
    body && typeof body === 'object' && 'invite' in body
      ? { invite: inviteCode('https://elsewhere.local:3141', TOKEN) }
      : body;

  await studio.pairing.approve(id);
  await lab.pairing.match(id);
  await settled(() => lab.pairing.view().outgoing?.state === 'failed');
  expect(lab.pairing.view().outgoing).toMatchObject({
    error: "The invite isn't from the instance you're linking with.",
  });
  expect(lab.calls.joined).toEqual([]);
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

  const answered = async () =>
    (await lab.pairing.receive({ step: 'answered', id }, 'mallory')).status;

  expect(await answered()).toBe(200);
  await settled(() => toStudio.sent?.at(-1)?.step === 'check');
  expect(await answered()).toBe(200);
  await settled(() => toStudio.sent?.filter(({ step }) => step === 'check').length === 2);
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
    error: "Lab Mac hasn't heard yet. It finishes once you've pressed Codes match there.",
  });
  expect(studio.calls.joined).toHaveLength(0);

  await lab.pairing.match(id);
  await settled(() => studio.pairing.view().incoming[0]?.state === 'linked');
});

test('an approval lost after its owner confirmed the code on Lab Mac is asked for again while its page shows', async () => {
  let clock = 1000;
  const { lab, studio, toStudio, toLab } = pair({ studio: true }, () => clock);
  const id = (await lab.pairing.start(ROW)).outgoing?.id ?? '';

  await lab.pairing.match(id);
  toLab.down = true;
  await studio.pairing.approve(id);
  lab.pairing.view();
  expect(toStudio.sent?.filter(({ step }) => step === 'check')).toHaveLength(1);

  clock += 20_000;
  toStudio.down = true;
  lab.pairing.view();
  toStudio.down = false;
  expect(lab.pairing.view().outgoing?.state).toBe('waiting');

  clock += 20_000;
  await settled(() => lab.pairing.view().outgoing?.state === 'linked');
  expect(lab.calls.joined).toEqual([[inviteCode(STUDIO, TOKEN), LAB, studioCa]]);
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
  let clock = 1000;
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

  await expect(side(LAB, labCa, 'Lab Mac', toLinked, true).pairing.start(ROW)).rejects.toThrow(
    'Studio is in another group. Choose Leave on it or on this Visor, then link again.',
  );
  await expect(
    side(LAB, labCa, 'Lab Mac', { ...toLinked, tamper: () => 'unreadable' }, true).pairing.start(
      ROW,
    ),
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
  notify: async () => {},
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

  await studio.pairing.approve(asking?.id ?? '');
  await lab.pairing.match(started.outgoing?.id ?? '');
  await settled(() => studio.pairing.view().incoming[0]?.state === 'failed');
  expect(studio.calls.joined).toHaveLength(0);
});

const swappedInAnswer = (key: string, value: string) => (body: unknown) =>
  body && typeof body === 'object' && key in body ? { ...body, [key]: value } : body;

test.each([
  [
    'adds a holder',
    {
      rewrite: (step: Record<string, unknown>) =>
        step.step === 'request' ? { ...step, holder: 'https://mallory.example.com' } : step,
    },
    ROW,
  ],
  ["swaps the responder's nonce", { tamper: swappedInAnswer('nonce', 'c'.repeat(32)) }, ROW],
  [
    "advertises its own authority and swaps it into the responder's answer",
    { tamper: swappedInAnswer('ca', otherCa) },
    { ...ROW, ca: plainFingerprint(certificateFingerprint(otherCa)) },
  ],
])("a device in between that %s can't make the code match", async (_name, change, row) => {
  const { lab, studio, toStudio } = pair();

  Object.assign(toStudio, change);

  const started = await lab.pairing.start(row);

  expect(studio.pairing.view().incoming[0]?.code).not.toBe(started.outgoing?.code);
});

test.each([
  [
    'hides that the asker is in a group',
    { request: { linked: false } },
    { lab: true, studio: true },
  ],
  ['says the asker joins', { answer: { joins: STUDIO } }, {}],
  ['hides that the asker joins', { answer: { joins: undefined } }, { studio: true }],
  [
    'names another group to join',
    { answer: { joins: 'https://visor-mallory.local:3141' } },
    { studio: true },
  ],
])(
  "a device in between that %s can't make the code match",
  async (_name, change: { request?: object; answer?: object }, linked) => {
    const { lab, studio, toStudio } = pair(linked);

    toStudio.rewrite = (step) => (step.step === 'request' ? { ...step, ...change.request } : step);
    toStudio.tamper = (body) =>
      body && typeof body === 'object' && 'ca' in body ? { ...body, ...change.answer } : body;

    const started = await lab.pairing.start(ROW);
    const [asking] = studio.pairing.view().incoming;

    expect(asking?.code).toMatch(/^\d{6}$/);
    expect(asking?.code).not.toBe(started.outgoing?.code);
  },
);

test("a reveal that doesn't match its commitment ends the request", async () => {
  const studio = side(STUDIO, studioCa, 'Studio', {}).pairing;

  const answer = await studio.receive(request(), 'lab');
  const { id } = answer.body as { id: string };

  expect((await studio.receive({ step: 'reveal', id, nonce: 'a'.repeat(32) }, 'lab')).status).toBe(
    403,
  );
  expect(studio.view().incoming).toEqual([]);
});

test('an older Visor asking a linked one, an unreadable step and an authority that could vouch for any site are refused', async () => {
  const linked = side(STUDIO, studioCa, 'Studio', {}, true).pairing;

  expect(await linked.receive(request(), 'lab')).toMatchObject({
    status: 409,
    body: {
      error:
        'Studio is in a group already. Update this Visor, or click Link beside it on Studio instead.',
    },
  });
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
  const cancel = { step: 'cancel', id: 'a'.repeat(32), nonce: 'a'.repeat(32) };

  const answers = await Promise.all(
    Array.from({ length: 25 }, () => studio.receive(cancel, '10.0.1.66')),
  );

  expect(answers.filter((answer) => answer.status === 429)).toHaveLength(15);
  expect((await studio.receive(cancel, '10.0.1.20')).status).toBe(404);
});

const asker = (studio: ReturnType<typeof createPairing>, client: string) => {
  const nonce = 'a'.repeat(32);
  const commit = createHash('sha256').update(nonce).digest('hex');

  return {
    ask: (host: string) =>
      studio.receive(
        { ...request(`https://${host}.local:3141`, 'Lab Mac'), commit, linked: false },
        client,
      ),
    reveal: (id: string) => studio.receive({ step: 'reveal', id, nonce }, client),
  };
};

const idOf = ({ body }: { body: object }) => (body as { id: string }).id;

const BUSY = {
  status: 429,
  body: {
    error: 'Studio has another link request open. Close it there, or try again in a few minutes.',
  },
};

test.each([{ studio: true }, { studio: false }])(
  'a request whose code shows gives way to no other, the same device included, until it has left the screen: %o',
  async (linked) => {
    let clock = 1000;
    const { lab, studio } = pair(linked, () => clock);
    const mallory = asker(studio.pairing, LAB);
    const started = await lab.pairing.start(ROW);
    const id = started.outgoing?.id ?? '';
    const shows = () => studio.pairing.view().incoming.map((side) => side.id);

    for (const nonce of [undefined, 'b'.repeat(32)]) {
      const taken = await studio.pairing.receive({ step: 'cancel', id, nonce }, LAB);

      expect([400, 403]).toContain(taken.status);
    }

    expect(await mallory.ask('visor-lab')).toMatchObject(BUSY);
    expect(shows()).toEqual([id]);

    clock += 3 * 60_000;
    expect(shows()).toEqual([]);
    expect(await mallory.ask('visor-lab')).toMatchObject(BUSY);

    clock += 10_000;
    expect(await mallory.ask('visor-lab')).toMatchObject({ status: 200 });
  },
);

test('a request that never shows its code holds others off for seconds only', async () => {
  let clock = 1000;
  const { lab, studio } = pair({}, () => clock);
  const silent = asker(studio.pairing, '10.0.1.66');

  const first = idOf(await silent.ask('visor-one'));

  expect(idOf(await silent.ask('visor-two'))).not.toBe(first);
  await expect(lab.pairing.start(ROW)).rejects.toThrow('Studio has another link request open.');

  clock += 15_000;

  const started = await lab.pairing.start(ROW);

  expect(studio.pairing.view().incoming).toMatchObject([
    { url: LAB, code: started.outgoing?.code },
  ]);
});

test('another Visor gets its turn once the owner turns the first down', async () => {
  const { lab, studio } = pair();
  const other = asker(studio.pairing, '10.0.1.66');
  const id = idOf(await other.ask('visor-one'));

  await other.reveal(id);
  await expect(lab.pairing.start(ROW)).rejects.toThrow('Studio has another link request open.');
  await studio.pairing.deny(id);

  const started = await lab.pairing.start(ROW);

  expect(
    (await studio.pairing.approve(shown(studio.pairing, started.outgoing?.code))).incoming,
  ).toMatchObject([{ url: LAB, state: 'waiting' }]);
  expect(studio.calls.notes.map((note) => note.tag)).toEqual(['link request', 'link request']);
});

test('Lab Mac asking again takes its earlier request back first', async () => {
  const { lab, studio } = pair();

  await lab.pairing.start(ROW);

  const again = await lab.pairing.start(ROW);

  expect(studio.pairing.view().incoming).toMatchObject([{ code: again.outgoing?.code }]);
});

test('Studio asking Lab Mac while Lab Mac asks it is pointed to the code it shows already', async () => {
  const { lab, studio } = pair();
  const row = { ...ROW, url: LAB, ca: plainFingerprint(certificateFingerprint(labCa)) };

  await lab.pairing.start(ROW);
  await expect(studio.pairing.start(row)).rejects.toThrow(
    'Lab Mac is asking to link with this Visor already. Approve it here instead.',
  );
  expect(lab.pairing.view().incoming).toEqual([]);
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
