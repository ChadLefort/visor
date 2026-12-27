import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
} from '@visor/shared/link/instances';
import { LINK_PAIR_PATH, LINK_VERSION, PairingIdSchema } from '@visor/shared/link/link';
import type {
  LinkMember,
  PairingSide,
  PairingStartSchema,
  PairingView,
} from '@visor/shared/link/link';
import { LINK_REQUEST_TAG } from '@visor/shared/notifications/push';
import { RequestError } from '@visor/shared/responses';
import { plainFingerprint } from '@visor/shared/sharing/certificates';
import { isOwnAddress } from '@visor/shared/sharing/sharing';
import { LRUCache } from 'lru-cache';
import * as z from 'zod';

import { createRateLimit } from '~/server/runtime/rate-limit';
import { AuthoritySchema, certificateFingerprint } from '~/server/sharing/authority';

import { parseInviteCode } from './config';
import { peerRefusal, postToPeer } from './peer-call';

const logger = getLogger(['visor', 'link', 'pairing']);

const REVEAL_MS = 15_000;
const INCOMING_MS = 3 * 60_000;
const CLOSING_MS = 10_000;
const OUTGOING_MS = 5 * 60_000;
const RECHECK_MS = 20_000;

const REQUESTS_PER_MINUTE = 40;
const CLIENT_REQUESTS_PER_MINUTE = 10;
const NOTICES_PER_MINUTE = 2;

export const PAIRING_BODY_BYTES = 32_768;

type NearbyRow = z.infer<typeof PairingStartSchema>;

export type PairingOptions = {
  self: () => Promise<{ url: string; ca: string } | undefined>;
  own: () => Promise<Omit<LinkMember, 'url'>>;
  holder: () => Promise<string | undefined>;
  found: (row: NearbyRow) => Promise<{ url: string; ca: string; local?: string } | undefined>;
  link: {
    view: () => { linked: boolean; members?: { url: string }[] };
    invite: (input: { origin: string }) => Promise<{ code: string }>;
    joinPinned: (code: string, origin: string, ca: string) => Promise<unknown>;
    pin: (ca: string) => Promise<void>;
  };
  adoptGroup: (holder: string) => Promise<void>;
  notify: (notice: { title: string; body: string; path: string; tag: string }) => Promise<void>;
  fetch?: typeof fetch;
  now?: () => number;
};

const sha256 = (text: string) => createHash('sha256').update(text).digest();

type Transcript = {
  responderCa: string;
  initiatorCa: string;
  initiatorNonce: string;
  responderNonce: string;
  initiator: string;
  responder: string;
  holder?: string;
  toJoin?: true;
};

/**
 * The initiator commits to its nonce before seeing the responder's, and the responder picks its
 * nonce before seeing the initiator's, so a device in between can't pick a nonce to force matching
 * codes, and altering an address or authority changes the code.
 */
const matchingCode = (transcript: Transcript) =>
  String(
    sha256(
      [
        transcript.toJoin ? 'visor-link-join-1' : 'visor-link-2',
        certificateFingerprint(transcript.responderCa),
        certificateFingerprint(transcript.initiatorCa),
        transcript.initiatorNonce,
        transcript.responderNonce,
        transcript.initiator,
        transcript.responder,
        transcript.holder ?? '',
      ].join('|'),
    ).readUInt32BE(0) % 1_000_000,
  ).padStart(6, '0');

const NonceSchema = z.string().regex(/^[0-9a-f]{32}$/);
const AddressSchema = z.string().max(2048).refine(isOwnAddress);
const VersionSchema = z.number().optional().catch(undefined);
const HolderSchema = AddressSchema.optional();
const InviteSchema = z.string().max(4096);

const FromSchema = z.object({
  url: AddressSchema,
  name: InstanceNameSchema,
  color: z.optional(InstanceColorSchema).catch(undefined),
  icon: z.optional(InstanceIconSchema).catch(undefined),
});

const StepSchema = z.discriminatedUnion('step', [
  z.object({
    step: z.literal('request'),
    from: FromSchema,
    ca: AuthoritySchema,
    commit: z.string().regex(/^[0-9a-f]{64}$/),
    holder: HolderSchema,
    linked: z.boolean().optional().catch(undefined),
    version: VersionSchema,
  }),
  z.object({ step: z.literal('reveal'), id: PairingIdSchema, nonce: NonceSchema }),
  z.object({ step: z.literal('check'), id: PairingIdSchema }),
  z.object({ step: z.literal('confirm'), id: PairingIdSchema, invite: InviteSchema }),
  z.object({ step: z.literal('join'), id: PairingIdSchema, nonce: NonceSchema }),
  z.object({ step: z.literal('cancel'), id: PairingIdSchema, nonce: NonceSchema }),
  z.object({ step: z.literal('answered'), id: PairingIdSchema }),
]);

type Step = z.infer<typeof StepSchema>;

const RequestAnswerSchema = z.object({
  id: PairingIdSchema,
  ca: AuthoritySchema,
  nonce: NonceSchema,
  ...FromSchema.omit({ url: true }).shape,
  joins: AddressSchema.optional(),
  version: VersionSchema,
});

const JoinAnswerSchema = z.object({ invite: InviteSchema, holder: HolderSchema });

const CheckAnswerSchema = z.object({ answer: z.enum(['pending', 'approved', 'denied']) });

type Incoming = PairingSide & {
  ca: string;
  commit: string;
  nonce: string;
  holder?: string;
  client: string;
  until: number;
  expected?: string;
  answer?: 'approved' | 'denied';
  invited?: boolean;
};

type Outgoing = PairingSide & {
  ca: string;
  nonce: string;
  at: string;
  until: number;
  matched?: boolean;
  checked?: number;
  invited?: boolean;
  settling?: boolean;
  again?: boolean;
};

type Answer = { status: 200 | 400 | 403 | 404 | 409 | 429; body: object };

type PairingState = {
  options: PairingOptions;
  now: () => number;
  incoming?: Incoming;
  outgoing?: Outgoing;
  allow: () => boolean;
  allowClient: (client: string) => boolean;
  allowNotice: () => boolean;
};

const refuse = (message: string) => new RequestError('invalid-request', message);

const NOT_SHARING = "It isn't sharing with Visor's own certificates.";

const WRONG_WAY = 'Start the link again.';

const UNPROVEN: Answer = { status: 403, body: { error: "The link request didn't check out." } };

const older = (name: string) => `${name} runs an older Visor. Update it to link with it.`;

const nonce = () => randomBytes(16).toString('hex');

const sameText = (left: string, right: string) =>
  left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));

const committedTo = (incoming: Incoming, theirs: string) =>
  sameText(sha256(theirs).toString('hex'), incoming.commit);

const sideOf = ({
  id,
  name,
  url,
  color,
  icon,
  code,
  state,
  toJoin,
  error,
}: PairingSide): PairingSide => ({
  id,
  name,
  url,
  ...(color ? { color } : {}),
  ...(icon ? { icon } : {}),
  ...(code ? { code } : {}),
  state,
  ...(toJoin ? { toJoin } : {}),
  ...(error ? { error } : {}),
});

const live = <T extends { until: number }>(state: PairingState, side: T | undefined) =>
  side && side.until > state.now() ? side : undefined;

const MAX_CLIENTS = 256;

const createClientLimit = (perMinute: number, now: () => number) => {
  const clients = new LRUCache<string, () => boolean>({ max: MAX_CLIENTS });

  return (client: string) => {
    const allow = clients.get(client) ?? createRateLimit(perMinute, now);

    clients.set(client, allow);

    return allow();
  };
};

// The first step goes out before either side trusts the other, so it carries nothing secret, and
// what comes back counts only once the owner approves the code. Every later step but `answered`
// is pinned.
const send = async (state: PairingState, url: string, body: Step, ca?: string) => {
  const { response, value } = await postToPeer(
    state.options.fetch ?? fetch,
    url,
    LINK_PAIR_PATH,
    body,
    {
      redirect: 'error',
      tls: ca ? { ca: [ca] } : { rejectUnauthorized: false },
      limit: PAIRING_BODY_BYTES,
    },
  );

  if (!response.ok) throw refuse(peerRefusal(url, value));

  return value;
};

const withdraw = async (state: PairingState, { id, at, ca, nonce: mine }: Outgoing) => {
  state.outgoing = undefined;
  await send(state, at, { step: 'cancel', id, nonce: mine }, ca).catch(() => undefined);
};

const start = async (state: PairingState, row: NearbyRow) => {
  const { options } = state;
  const earlier = live(state, state.outgoing);

  if (earlier) await withdraw(state, earlier);

  const [found, self, own, holder] = await Promise.all([
    options.found(row),
    options.self(),
    options.own(),
    options.holder(),
  ]);

  if (!found) throw refuse("That Visor isn't sharing on this network any more.");

  if (!self) {
    throw refuse("Turn on Share on this network with Visor's own certificates to link by code.");
  }

  const { linked, members } = options.link.view();

  if (members?.some((member) => member.url === found.url)) throw refuse("It's linked already.");

  // The group will know it by the address it advertises, its owner's own included. The other side
  // works the code out from the address it goes by itself, so one advertised falsely never matches.
  const at = found.local ?? found.url;
  const mine = nonce();

  const answer = RequestAnswerSchema.parse(
    await send(state, at, {
      step: 'request',
      from: { url: self.url, ...own },
      ca: self.ca,
      commit: sha256(mine).toString('hex'),
      ...(holder ? { holder } : {}),
      linked,
      version: LINK_VERSION,
    }),
  );

  if ((answer.version ?? 0) < LINK_VERSION) throw refuse(older(answer.name));

  if (plainFingerprint(certificateFingerprint(answer.ca)) !== found.ca) {
    throw refuse("That Visor's certificate isn't the one it advertised.");
  }

  await send(state, at, { step: 'reveal', id: answer.id, nonce: mine }, answer.ca);

  const joins = linked ? undefined : answer.joins;
  const url = joins ?? found.url;
  const joining = joins ? { toJoin: true as const } : {};

  state.outgoing = {
    id: answer.id,
    name: answer.name,
    ...(answer.color ? { color: answer.color } : {}),
    ...(answer.icon ? { icon: answer.icon } : {}),
    url,
    at,
    ca: answer.ca,
    nonce: mine,
    ...joining,
    code: matchingCode({
      responderCa: answer.ca,
      initiatorCa: self.ca,
      initiatorNonce: mine,
      responderNonce: answer.nonce,
      initiator: self.url,
      responder: url,
      ...(holder ? { holder } : {}),
      ...joining,
    }),
    state: 'confirm',
    until: state.now() + OUTGOING_MS,
  };

  return view(state);
};

type Group = { url: string; ca: string; holder?: string };

const joinGroup = async (
  { options }: PairingState,
  { url, ca, holder = url }: Group,
  invite: string,
  origin: string,
) => {
  if (parseInviteCode(invite).url !== url) {
    throw refuse("The invite isn't from the instance you're linking with.");
  }

  await options.link.joinPinned(invite, origin, ca);
  void options.adoptGroup(holder).catch((error: unknown) => {
    logger.warning("The group's certificate could not be fetched: {error}", { error });
  });
};

// oxlint-disable-next-line visor/comments -- a device in between can end the first step's unpinned TLS and read the id
// So the group's invite also takes the nonce the asker committed to, which only went over pinned TLS.
const askToJoin = async (state: PairingState, outgoing: Outgoing, origin: string) => {
  const { id, at, ca, url, nonce: mine } = outgoing;

  const { invite, holder } = JoinAnswerSchema.parse(
    await send(state, at, { step: 'join', id, nonce: mine }, ca),
  );

  await joinGroup(state, { url, ca, ...(holder ? { holder } : {}) }, invite, origin);
  outgoing.state = 'linked';
};

const peerAnswer = async (state: PairingState, { id, at, ca }: Outgoing) =>
  CheckAnswerSchema.parse(await send(state, at, { step: 'check', id }, ca)).answer;

const settled = async (state: PairingState, outgoing: Outgoing, origin: string) => {
  const answer = await peerAnswer(state, outgoing);

  if (answer === 'denied') {
    outgoing.state = 'failed';
    outgoing.error = `${outgoing.name} turned it down.`;

    return;
  }

  if (answer !== 'approved' || !outgoing.matched) return;

  if (outgoing.toJoin) {
    await askToJoin(state, outgoing, origin);
    outgoing.invited = true;

    return;
  }

  const { code } = await state.options.link.invite({ origin });

  await state.options.link.pin(outgoing.ca);
  await send(state, outgoing.at, { step: 'confirm', id: outgoing.id, invite: code }, outgoing.ca);
  outgoing.invited = true;
};

// Anyone can send `answered`, so it only prompts a pinned `check` against the peer's authority.
const settle = async (state: PairingState, outgoing: Outgoing) => {
  const self = await state.options.self();

  if (outgoing.invited || outgoing.state === 'failed' || !self) return;

  if (outgoing.settling) {
    outgoing.again = true;

    return;
  }

  outgoing.settling = true;

  try {
    do {
      outgoing.again = false;
      await settled(state, outgoing, self.url);
    } while (outgoing.again && !outgoing.invited && !outgoing.error);
  } catch (error) {
    outgoing.state = 'failed';
    outgoing.error = error instanceof Error ? error.message : 'Linking failed.';
  } finally {
    outgoing.settling = false;
  }
};

const recheck = async (state: PairingState) => {
  const outgoing = live(state, state.outgoing);

  if (outgoing?.state !== 'waiting' || outgoing.invited || outgoing.settling) return;

  if (state.now() < (outgoing.checked ?? 0) + RECHECK_MS) return;

  outgoing.checked = state.now();

  const answer = await peerAnswer(state, outgoing).catch(() => 'pending');

  if (answer !== 'pending' && state.outgoing === outgoing) await settle(state, outgoing);
};

const matchOutgoing = async (state: PairingState, id: string) => {
  const outgoing = live(state, state.outgoing);

  if (!outgoing || outgoing.id !== id || outgoing.state !== 'confirm') {
    throw refuse('That link request has ended.');
  }

  outgoing.matched = true;
  outgoing.checked = state.now();
  outgoing.state = 'waiting';
  await settle(state, outgoing);

  return view(state);
};

const join = async (state: PairingState, incoming: Incoming, invite: string) => {
  const self = await state.options.self();

  if (!self) return;

  try {
    await joinGroup(state, incoming, invite, self.url);
    incoming.state = 'linked';
  } catch (error) {
    incoming.state = 'failed';
    incoming.error = error instanceof Error ? error.message : 'Linking failed.';
  }
};

const letIn = async (state: PairingState, incoming: Incoming, theirs: string): Promise<Answer> => {
  const { self, holder, link } = state.options;

  if (!committedTo(incoming, theirs)) return UNPROVEN;

  if (incoming.invited) return { status: 409, body: { error: WRONG_WAY } };

  incoming.invited = true;

  const [own, held] = await Promise.all([self(), holder()]);

  if (!own) return { status: 409, body: { error: NOT_SHARING } };

  await link.pin(incoming.ca);

  const { code } = await link.invite({ origin: own.url });

  return { status: 200, body: { invite: code, ...(held ? { holder: held } : {}) } };
};

const shownState = (state: PairingState, side: Incoming | Outgoing) =>
  side.state === 'waiting' &&
  side.invited &&
  state.options.link.view().members?.some((member) => member.url === side.url)
    ? 'linked'
    : side.state;

const view = (state: PairingState): PairingView => {
  const outgoing = live(state, state.outgoing);
  const incoming = live(state, state.incoming);

  return {
    ...(outgoing ? { outgoing: sideOf({ ...outgoing, state: shownState(state, outgoing) }) } : {}),
    incoming:
      incoming?.expected && incoming.answer !== 'denied'
        ? [sideOf({ ...incoming, state: shownState(state, incoming), code: incoming.expected })]
        : [],
  };
};

const groupRefusal = (name: string, askerLinked: boolean | undefined) =>
  askerLinked
    ? `${name} is in another group. Choose Leave on it or on this Visor, then link again.`
    : `${name} is in a group already. Update this Visor, or click Link beside it on ${name} instead.`;

type Request = Extract<Step, { step: 'request' }>;

const askedAlready = (state: PairingState, url: string) => {
  const outgoing = live(state, state.outgoing);

  return outgoing?.url === url && ['confirm', 'waiting'].includes(shownState(state, outgoing));
};

const refusal = (state: PairingState, step: Request, name: string) => {
  const { version = 0, linked, from } = step;

  if (version < LINK_VERSION) return `Update this Visor to link with ${name}.`;

  if (version > LINK_VERSION) return older(name);

  if (state.options.link.view().linked && linked !== false) return groupRefusal(name, linked);

  return askedAlready(state, from.url)
    ? `${name} is asking to link with this Visor already. Approve it here instead.`
    : undefined;
};

// oxlint-disable-next-line visor/comments -- a person who has compared the codes presses Approve without reading them again
// So nothing takes the place of a request that shows, not even for the same device, until the owner
// closes it, its asker takes it back or it runs out, and the dialog has had a moment to close.
const occupied = ({ now, incoming }: PairingState, client: string) => {
  if (!incoming || incoming.answer === 'denied') return false;

  return incoming.expected
    ? now() < incoming.until + CLOSING_MS
    : now() < incoming.until && incoming.client !== client;
};

const requested = async (state: PairingState, step: Request, client: string): Promise<Answer> => {
  const own = await state.options.own();
  const self = await state.options.self();
  const refused = refusal(state, step, own.name) ?? (self ? undefined : NOT_SHARING);

  if (!self || refused) return { status: 409, body: { error: refused } };

  if (occupied(state, client)) {
    return {
      status: 429,
      body: {
        error: `${own.name} has another link request open. Close it there, or try again in a few minutes.`,
      },
    };
  }

  const mine = nonce();
  const id = nonce();
  const { linked } = state.options.link.view();

  state.incoming = {
    id,
    ...step.from,
    ca: step.ca,
    commit: step.commit,
    nonce: mine,
    ...(step.holder ? { holder: step.holder } : {}),
    ...(linked ? { toJoin: true as const } : {}),
    client,
    state: 'confirm',
    until: state.now() + REVEAL_MS,
  };

  return {
    status: 200,
    body: {
      id,
      ca: self.ca,
      nonce: mine,
      ...own,
      ...(linked ? { joins: self.url } : {}),
      version: LINK_VERSION,
    },
  };
};

const revealed = async (
  state: PairingState,
  incoming: Incoming,
  theirs: string,
): Promise<Answer> => {
  const self = await state.options.self();

  if (!self || !committedTo(incoming, theirs)) {
    if (state.incoming === incoming) state.incoming = undefined;

    return UNPROVEN;
  }

  incoming.until = state.now() + INCOMING_MS;

  incoming.expected = matchingCode({
    responderCa: self.ca,
    initiatorCa: incoming.ca,
    initiatorNonce: theirs,
    responderNonce: incoming.nonce,
    initiator: incoming.url,
    responder: self.url,
    ...(incoming.holder ? { holder: incoming.holder } : {}),
    ...(incoming.toJoin ? { toJoin: true } : {}),
  });

  if (state.allowNotice()) {
    void state.options.notify({
      title: `${incoming.name} wants to link`,
      body: `Code ${incoming.expected}. Approve it in Visor if ${incoming.name} shows the same code.`,
      path: '/settings/instances',
      tag: LINK_REQUEST_TAG,
    });
  }

  return { status: 200, body: { ok: true } };
};

const receive = async (state: PairingState, input: unknown, client: string): Promise<Answer> => {
  if (!state.allowClient(client) || !state.allow()) {
    return { status: 429, body: { error: 'Too many link requests. Try again in a minute.' } };
  }

  const parsed = StepSchema.safeParse(input);

  if (!parsed.success) return { status: 400, body: { error: 'Send a link request Visor reads.' } };

  const step = parsed.data;

  if (step.step === 'request') return requested(state, step, client);

  if (step.step === 'answered') {
    const outgoing = live(state, state.outgoing);

    if (!outgoing || !sameText(outgoing.id, step.id)) {
      return { status: 404, body: { error: 'That link request has ended.' } };
    }

    // Answered at once: settling runs through the other side's join, longer than its call waits.
    void settle(state, outgoing);

    return { status: 200, body: { ok: true } };
  }

  const incoming = live(state, state.incoming);

  if (!incoming || !sameText(incoming.id, step.id)) {
    return { status: 404, body: { error: 'That link request has ended.' } };
  }

  if (step.step === 'cancel') {
    if (!committedTo(incoming, step.nonce)) return UNPROVEN;

    state.incoming = undefined;

    return { status: 200, body: { ok: true } };
  }

  if (step.step === 'reveal') {
    return incoming.expected
      ? { status: 409, body: { error: 'Already revealed.' } }
      : revealed(state, incoming, step.nonce);
  }

  if (step.step === 'check') return { status: 200, body: { answer: incoming.answer ?? 'pending' } };

  if (incoming.answer !== 'approved' || incoming.state !== 'waiting') {
    return { status: 409, body: { error: 'Approve it on that Visor first.' } };
  }

  if (step.step === 'join') {
    return incoming.toJoin
      ? letIn(state, incoming, step.nonce)
      : { status: 409, body: { error: WRONG_WAY } };
  }

  if (incoming.toJoin) return { status: 409, body: { error: WRONG_WAY } };

  await join(state, incoming, step.invite);

  return { status: 200, body: { ok: true } };
};

const answered = async (state: PairingState, id: string, answer: 'approved' | 'denied') => {
  const incoming = live(state, state.incoming);

  if (
    incoming?.id !== id ||
    !incoming.expected ||
    incoming.state !== 'confirm' ||
    incoming.answer
  ) {
    throw refuse('That link request has ended.');
  }

  incoming.answer = answer;

  if (answer === 'approved') incoming.state = 'waiting';

  // Unpinned like the first step: it carries nothing the other side takes on its word, and one
  // linked by a public address serves a certificate its own authority didn't issue.
  try {
    await send(state, incoming.url, { step: 'answered', id });
  } catch {
    if (incoming.state === 'waiting') {
      incoming.error = `${incoming.name} hasn't heard yet. It finishes once you've pressed Codes match there.`;
    }
  }

  return view(state);
};

export const createPairing = (options: PairingOptions) => {
  const now = options.now ?? Date.now;

  const state: PairingState = {
    options,
    now,
    allow: createRateLimit(REQUESTS_PER_MINUTE, now),
    allowClient: createClientLimit(CLIENT_REQUESTS_PER_MINUTE, now),
    allowNotice: createRateLimit(NOTICES_PER_MINUTE, now),
  };

  return {
    view: () => {
      void recheck(state);

      return view(state);
    },
    start: (row: NearbyRow) => start(state, row),
    receive: (input: unknown, client: string) => receive(state, input, client),
    match: (id: string) => matchOutgoing(state, id),
    approve: (id: string) => answered(state, id, 'approved'),
    deny: (id: string) => answered(state, id, 'denied'),
    cancel: async (id: string) => {
      const outgoing = live(state, state.outgoing);

      if (outgoing?.id === id) await withdraw(state, outgoing);

      if (state.incoming?.id === id) state.incoming = undefined;

      return view(state);
    },
  };
};
