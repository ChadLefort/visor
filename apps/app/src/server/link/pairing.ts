import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { plainFingerprint } from '@visor/shared/certificates';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
} from '@visor/shared/instances';
import {
  LINK_PAIR_PATH,
  type LinkMember,
  PairingIdSchema,
  type PairingSide,
  type PairingView,
} from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';
import { isOwnAddress } from '@visor/shared/sharing';
import * as z from 'zod';

import { createRateLimit } from '@/server/runtime/rate-limit';
import { AuthoritySchema, certificateFingerprint } from '@/server/sharing/authority';

import { parseInviteCode } from './config';
import { peerRefusal, postToPeer } from './peer-call';

const logger = getLogger(['visor', 'link', 'pairing']);

const INCOMING_MS = 3 * 60_000;
const OUTGOING_MS = 5 * 60_000;

/** How long after the owner last had Settings, Instances open a link request is still taken. */
const READY_MS = 2 * 60_000;

const REQUESTS_PER_MINUTE = 40;
const CLIENT_REQUESTS_PER_MINUTE = 10;
const NOTICES_PER_MINUTE = 2;

/**
 * Requests waiting for a code at once, one per client, so no one of them holds the only place. A
 * new one takes the place of the oldest that never revealed its nonce, so places can't be held by
 * asking alone.
 */
const MAX_WAITING = 4;

/** Wrong codes before every waiting request ends, to be started again from the other Visor. */
const MAX_WRONG_CODES = 5;

export const PAIRING_BODY_BYTES = 32_768;

type NearbyRow = { id: string; ca: string; url: string; local?: string | undefined };

export type PairingOptions = {
  /** Where others reach this instance, and the authority its certificate is from. */
  self: () => Promise<{ url: string; ca: string } | undefined>;
  own: () => Promise<Omit<LinkMember, 'url'>>;
  /** Who holds the group's authority, when it isn't this instance. */
  holder: () => Promise<string | undefined>;
  /**
   * A Visor found nearby, by the id, authority and addresses its row in Nearby has. `local` is
   * where its certificate is from that authority, when its address is its owner's own.
   */
  found: (row: NearbyRow) => Promise<{ url: string; ca: string; local?: string } | undefined>;
  link: {
    view: () => { linked: boolean; members?: { url: string }[] };
    invite: (input: { origin: string }) => Promise<{ code: string }>;
    joinPinned: (code: string, origin: string, ca: string) => Promise<unknown>;
    pin: (ca: string) => Promise<void>;
  };
  adoptGroup: (holder: string) => Promise<void>;
  notify: (notice: { title: string; body: string; path: string; tag: string }) => void;
  fetch?: typeof fetch;
  now?: () => number;
};

const sha256 = (text: string) => createHash('sha256').update(text).digest();

/** Everything both sides must agree on before either trusts the other. */
type Transcript = {
  responderCa: string;
  initiatorCa: string;
  initiatorNonce: string;
  responderNonce: string;
  initiator: string;
  responder: string;
  /** Who holds the initiator's group's authority, when that isn't the initiator. */
  holder?: string;
};

/**
 * The six digits the initiator shows and the responder's owner types, worked out from both
 * authorities, both nonces, both addresses and the holder of the group's authority. Each side
 * commits to its nonce before seeing the other's, so a device in between can't pick its own to
 * make the codes match, and one that changes an address or authority on the way changes the code.
 */
export const matchingCode = (transcript: Transcript) =>
  String(
    sha256(
      [
        'visor-link-2',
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
    holder: AddressSchema.optional(),
  }),
  z.object({ step: z.literal('reveal'), id: PairingIdSchema, nonce: NonceSchema }),
  z.object({ step: z.literal('check'), id: PairingIdSchema }),
  z.object({ step: z.literal('confirm'), id: PairingIdSchema, invite: z.string().max(4096) }),
  z.object({ step: z.literal('cancel'), id: PairingIdSchema }),
]);

type Step = z.infer<typeof StepSchema>;

// The asked side introduces itself as the asking one does, so each shows the other's badge.
const RequestAnswerSchema = z.object({
  id: PairingIdSchema,
  ca: AuthoritySchema,
  nonce: NonceSchema,
  ...FromSchema.omit({ url: true }).shape,
});

const CheckAnswerSchema = z.object({ matched: z.boolean() });

type Incoming = PairingSide & {
  ca: string;
  commit: string;
  nonce: string;
  holder?: string;
  client: string;
  until: number;
  /** The digits its owner sees, kept here to compare with what this one's owner types. */
  expected?: string;
  /** This instance's owner typed its digits. */
  matched: boolean;
};

/** `at` is where its steps go: its `.local` address, which its pinned authority vouches for. */
type Outgoing = PairingSide & { ca: string; at: string; until: number };

/** What another instance's step gets back. */
type Answer = { status: 200 | 400 | 403 | 404 | 409 | 429; body: object };

type PairingState = {
  options: PairingOptions;
  now: () => number;
  incoming: Incoming[];
  outgoing?: Outgoing;
  readyUntil: number;
  wrongCodes: number;
  allow: () => boolean;
  allowClient: (client: string) => boolean;
  allowNotice: () => boolean;
};

const refuse = (message: string) => new WorkflowControlError('invalid-request', message);

const nonce = () => randomBytes(16).toString('hex');

const sameText = (left: string, right: string) =>
  left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));

const sideOf = ({ id, name, url, color, icon, code, state, error }: PairingSide): PairingSide => ({
  id,
  name,
  url,
  ...(color ? { color } : {}),
  ...(icon ? { icon } : {}),
  ...(code ? { code } : {}),
  state,
  ...(error ? { error } : {}),
});

const live = <T extends { until: number }>(state: PairingState, side: T | undefined) =>
  side && side.until > state.now() ? side : undefined;

const waiting = (state: PairingState) => {
  state.incoming = state.incoming.filter((item) => item.until > state.now());

  return state.incoming;
};

// The most clients counted at once; past it the one seen longest ago is forgotten.
const MAX_CLIENTS = 256;

const createClientLimit = (perMinute: number, now: () => number) => {
  const clients = new Map<string, () => boolean>();

  return (client: string) => {
    const allow = clients.get(client) ?? createRateLimit(perMinute, now);

    clients.delete(client);
    clients.set(client, allow);

    if (clients.size > MAX_CLIENTS) clients.delete(clients.keys().next().value ?? client);

    return allow();
  };
};

// The first step goes out before either side trusts the other, so it carries nothing secret, and
// what comes back counts only once the code is typed. Every later step is pinned.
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

const start = async (state: PairingState, row: NearbyRow) => {
  const { options } = state;

  const [found, self, own, holder] = await Promise.all([
    options.found(row),
    options.self(),
    options.own(),
    options.holder(),
  ]);

  if (!found) throw refuse("That Visor isn't sharing on this network any more.");

  if (!self)
    throw refuse("Turn on Share on this network with Visor's own certificates to link by code.");

  if (options.link.view().members?.some((member) => member.url === found.url))
    throw refuse("It's linked already.");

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
    }),
  );

  if (plainFingerprint(certificateFingerprint(answer.ca)) !== found.ca)
    throw refuse("That Visor's certificate isn't the one it advertised.");

  await send(state, at, { step: 'reveal', id: answer.id, nonce: mine }, answer.ca);

  state.outgoing = {
    id: answer.id,
    name: answer.name,
    ...(answer.color ? { color: answer.color } : {}),
    ...(answer.icon ? { icon: answer.icon } : {}),
    url: found.url,
    at,
    ca: answer.ca,
    code: matchingCode({
      responderCa: answer.ca,
      initiatorCa: self.ca,
      initiatorNonce: mine,
      responderNonce: answer.nonce,
      initiator: self.url,
      responder: found.url,
      ...(holder ? { holder } : {}),
    }),
    state: 'confirm',
    until: state.now() + OUTGOING_MS,
  };

  return view(state);
};

// The invite goes out only once the other side says its owner typed this side's digits. That
// answer is only as good as the owner seeing it there too, which is why this is theirs to press.
const confirmOutgoing = async (state: PairingState, id: string) => {
  const outgoing = live(state, state.outgoing);
  const self = await state.options.self();

  if (!outgoing || outgoing.id !== id || outgoing.state !== 'confirm' || !self)
    throw refuse('That link request has ended.');

  const { matched } = CheckAnswerSchema.parse(
    await send(state, outgoing.at, { step: 'check', id }, outgoing.ca),
  );

  if (!matched) throw refuse(`Type the code on ${outgoing.name} first, then link here.`);

  const { code } = await state.options.link.invite({ origin: self.url });

  await state.options.link.pin(outgoing.ca);
  await send(state, outgoing.at, { step: 'confirm', id, invite: code }, outgoing.ca);
  outgoing.state = 'waiting';

  return view(state);
};

const join = async (state: PairingState, incoming: Incoming, invite: string) => {
  const self = await state.options.self();

  if (!self) return;

  try {
    if (parseInviteCode(invite).url !== incoming.url)
      throw refuse("The invite isn't from the instance that asked to link.");

    await state.options.link.joinPinned(invite, self.url, incoming.ca);
    incoming.state = 'linked';
    void state.options.adoptGroup(incoming.holder ?? incoming.url).catch((error: unknown) => {
      logger.warning("The group's certificate could not be fetched: {error}", { error });
    });
  } catch (error) {
    incoming.state = 'failed';
    incoming.error = error instanceof Error ? error.message : 'Linking failed.';
  }
};

// Linked once the other instance is in the group, which joining it puts it in.
const outgoingState = (state: PairingState, outgoing: Outgoing) =>
  outgoing.state === 'waiting' &&
  state.options.link.view().members?.some((member) => member.url === outgoing.url)
    ? 'linked'
    : outgoing.state;

const view = (state: PairingState): PairingView => {
  const outgoing = live(state, state.outgoing);

  return {
    ...(outgoing
      ? { outgoing: sideOf({ ...outgoing, state: outgoingState(state, outgoing) }) }
      : {}),
    // Shown only once the other side revealed its nonce, and never with the digits to type.
    incoming: waiting(state)
      .filter((item) => item.expected)
      .map(sideOf),
  };
};

const NOT_READY = 'Open Settings, Instances on that Visor, then link again.';

const requested = async (
  state: PairingState,
  step: Extract<Step, { step: 'request' }>,
  client: string,
): Promise<Answer> => {
  if (state.readyUntil <= state.now()) return { status: 409, body: { error: NOT_READY } };

  if (state.options.link.view().linked)
    return {
      status: 409,
      body: { error: 'It is linked to a group already. Remove it from that group first.' },
    };

  const self = await state.options.self();

  if (!self)
    return { status: 409, body: { error: "It isn't sharing with Visor's own certificates." } };

  // A client asking again takes its own place, never another's, whatever address it names.
  const others = waiting(state).filter((item) => item.client !== client);
  const unrevealed = others.find((item) => item.expected === undefined);

  if (others.length >= MAX_WAITING && !unrevealed)
    return {
      status: 409,
      body: { error: 'Other link requests are waiting. Try again in a few minutes.' },
    };

  const kept = others.length >= MAX_WAITING ? others.filter((item) => item !== unrevealed) : others;

  const mine = nonce();
  const id = nonce();

  state.incoming = [
    ...kept,
    {
      id,
      ...step.from,
      ca: step.ca,
      commit: step.commit,
      nonce: mine,
      ...(step.holder ? { holder: step.holder } : {}),
      client,
      state: 'confirm',
      until: state.now() + INCOMING_MS,
      matched: false,
    },
  ];

  return {
    status: 200,
    body: { id, ca: self.ca, nonce: mine, ...(await state.options.own()) },
  };
};

const revealed = async (
  state: PairingState,
  incoming: Incoming,
  theirs: string,
): Promise<Answer> => {
  const self = await state.options.self();

  if (!self || !sameText(sha256(theirs).toString('hex'), incoming.commit)) {
    state.incoming = state.incoming.filter((item) => item !== incoming);

    return { status: 403, body: { error: "The link request didn't check out." } };
  }

  incoming.expected = matchingCode({
    responderCa: self.ca,
    initiatorCa: incoming.ca,
    initiatorNonce: theirs,
    responderNonce: incoming.nonce,
    initiator: incoming.url,
    responder: self.url,
    ...(incoming.holder ? { holder: incoming.holder } : {}),
  });

  // One notice for however many ask, and never the digits: typing them proves the owner read them
  // off the other Visor.
  if (state.allowNotice())
    state.options.notify({
      title: `Link with ${incoming.name}?`,
      body: `Type the code ${incoming.name} shows, in Settings, Instances.`,
      path: '/settings/instances',
      tag: 'link request',
    });

  return { status: 200, body: { ok: true } };
};

/** Another instance's step, unauthenticated, so it's limited and checked before anything else. */
const receive = async (state: PairingState, input: unknown, client: string): Promise<Answer> => {
  if (!state.allowClient(client) || !state.allow())
    return { status: 429, body: { error: 'Too many link requests. Try again in a minute.' } };

  const parsed = StepSchema.safeParse(input);

  if (!parsed.success) return { status: 400, body: { error: 'Send a link request Visor reads.' } };

  const step = parsed.data;

  if (step.step === 'request') return requested(state, step, client);

  const incoming = waiting(state).find((item) => sameText(item.id, step.id));

  if (!incoming) return { status: 404, body: { error: 'That link request has ended.' } };

  if (step.step === 'cancel') {
    state.incoming = state.incoming.filter((item) => item !== incoming);

    return { status: 200, body: { ok: true } };
  }

  if (step.step === 'reveal')
    return incoming.expected
      ? { status: 409, body: { error: 'Already revealed.' } }
      : revealed(state, incoming, step.nonce);

  if (step.step === 'check') return { status: 200, body: { matched: incoming.matched } };

  if (!incoming.matched || incoming.state !== 'waiting')
    return { status: 409, body: { error: 'Type the code on it first.' } };

  await join(state, incoming, step.invite);

  return { status: 200, body: { ok: true } };
};

// Typed digits are compared with every waiting request's, so a stranger's request beside the real
// one changes nothing: only the one whose digits the owner read is taken, and the rest end.
const typed = (state: PairingState, code: string) => {
  const matches = waiting(state).filter(
    (item) =>
      item.expected !== undefined && item.state === 'confirm' && sameText(item.expected, code),
  );

  const [match] = matches;

  if (!match || matches.length > 1) {
    state.wrongCodes += 1;

    if (state.wrongCodes < MAX_WRONG_CODES)
      throw refuse("That isn't the code it shows. Try again.");

    state.incoming = [];
    state.readyUntil = 0;

    throw refuse('Too many wrong codes. Start linking again from the other Visor.');
  }

  match.matched = true;
  match.state = 'waiting';
  state.incoming = [match];

  return view(state);
};

/**
 * Linking with a matching code. The owner picks a Visor from Nearby, which shows six digits; the
 * owner types them on the one picked, and then presses Link on the first. The one picked joins
 * this one's group through the usual invite, with each side's certificate authority pinned rather
 * than installed. Requests are taken only while the owner has Settings, Instances open here.
 */
export const createPairing = (options: PairingOptions) => {
  const now = options.now ?? Date.now;

  const state: PairingState = {
    options,
    now,
    incoming: [],
    readyUntil: 0,
    wrongCodes: 0,
    allow: createRateLimit(REQUESTS_PER_MINUTE, now),
    allowClient: createClientLimit(CLIENT_REQUESTS_PER_MINUTE, now),
    allowNotice: createRateLimit(NOTICES_PER_MINUTE, now),
  };

  return {
    view: () => view(state),
    /** The owner has Settings, Instances open, so link requests are taken for a while. */
    ready: () => {
      if (state.readyUntil <= now()) state.wrongCodes = 0;

      state.readyUntil = now() + READY_MS;

      return view(state);
    },
    start: (row: NearbyRow) => start(state, row),
    receive: (input: unknown, client: string) => receive(state, input, client),
    /** The owner typed the digits another Visor shows. */
    enter: (code: string) => typed(state, code),
    /** The owner pressed Link on the Visor that asked, once the other took its digits. */
    confirm: (id: string) => confirmOutgoing(state, id),
    cancel: async (id: string) => {
      const outgoing = live(state, state.outgoing);

      if (outgoing?.id === id) {
        state.outgoing = undefined;
        await send(state, outgoing.at, { step: 'cancel', id }, outgoing.ca).catch(() => undefined);
      }

      state.incoming = state.incoming.filter((item) => item.id !== id);

      return view(state);
    },
  };
};
