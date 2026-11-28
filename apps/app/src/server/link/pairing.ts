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
  LINK_VERSION,
  type LinkMember,
  PairingIdSchema,
  type PairingSide,
  type PairingView,
} from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';
import { isOwnAddress } from '@visor/shared/sharing';
import * as z from 'zod';

import { createRateLimit } from '~/server/runtime/rate-limit';
import { AuthoritySchema, certificateFingerprint } from '~/server/sharing/authority';

import { parseInviteCode } from './config';
import { peerRefusal, postToPeer } from './peer-call';

const logger = getLogger(['visor', 'link', 'pairing']);

const INCOMING_MS = 3 * 60_000;
const OUTGOING_MS = 5 * 60_000;

const REQUESTS_PER_MINUTE = 40;
const CLIENT_REQUESTS_PER_MINUTE = 10;
const NOTICES_PER_MINUTE = 2;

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
    version: z.number().optional().catch(undefined),
  }),
  z.object({ step: z.literal('reveal'), id: PairingIdSchema, nonce: NonceSchema }),
  z.object({ step: z.literal('check'), id: PairingIdSchema }),
  z.object({ step: z.literal('confirm'), id: PairingIdSchema, invite: z.string().max(4096) }),
  z.object({ step: z.literal('cancel'), id: PairingIdSchema }),
  z.object({ step: z.literal('answered'), id: PairingIdSchema }),
]);

type Step = z.infer<typeof StepSchema>;

// The asked side introduces itself as the asking one does, so each shows the other's badge.
const RequestAnswerSchema = z.object({
  id: PairingIdSchema,
  ca: AuthoritySchema,
  nonce: NonceSchema,
  ...FromSchema.omit({ url: true }).shape,
  version: z.number().optional().catch(undefined),
});

const CheckAnswerSchema = z.object({ answer: z.enum(['pending', 'approved', 'denied']) });

type Incoming = PairingSide & {
  ca: string;
  commit: string;
  nonce: string;
  holder?: string;
  client: string;
  until: number;
  /** The digits both owners see, once it revealed its nonce. */
  expected?: string;
  /** What this instance's owner said, having compared the digits. */
  answer?: 'approved' | 'denied';
};

/** `at` is where its steps go: its `.local` address, which its pinned authority vouches for. */
type Outgoing = PairingSide & {
  ca: string;
  at: string;
  until: number;
  /** This instance's owner pressed Codes match. */
  matched?: boolean;
  /** The invite went out, once both owners confirmed. */
  invited?: boolean;
  /** Asking the other side what its owner said, so two notes that they answered ask once. */
  settling?: boolean;
  /** Another note came while asking. */
  again?: boolean;
};

/** What another instance's step gets back. */
type Answer = { status: 200 | 400 | 403 | 404 | 409 | 429; body: object };

type PairingState = {
  options: PairingOptions;
  now: () => number;
  incoming: Incoming[];
  outgoing?: Outgoing;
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
// what comes back counts only once the owner approves the code. Every later step is pinned.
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
      version: LINK_VERSION,
    }),
  );

  if ((answer.version ?? 0) < LINK_VERSION)
    throw refuse(`${answer.name} runs an older Visor. Update it to link with it.`);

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

const settled = async (state: PairingState, outgoing: Outgoing, origin: string) => {
  const { answer } = CheckAnswerSchema.parse(
    await send(state, outgoing.at, { step: 'check', id: outgoing.id }, outgoing.ca),
  );

  if (answer === 'denied') {
    outgoing.state = 'failed';
    outgoing.error = `${outgoing.name} turned it down.`;

    return;
  }

  if (answer !== 'approved' || !outgoing.matched) return;

  const { code } = await state.options.link.invite({ origin });

  await state.options.link.pin(outgoing.ca);
  await send(state, outgoing.at, { step: 'confirm', id: outgoing.id, invite: code }, outgoing.ca);
  outgoing.invited = true;
};

// Anyone can say the other side's owner answered, so it only prompts this one to ask that side
// itself, pinned to its authority. The invite goes out once that side says it was approved and
// this one's owner pressed Codes match, whichever came first. A word that comes while it's asking
// gets it asked again, so an answer between the two is never missed.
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
      // Turned down there, it ends with why.
    } while (outgoing.again && !outgoing.invited && !outgoing.error);
  } catch (error) {
    outgoing.state = 'failed';
    outgoing.error = error instanceof Error ? error.message : 'Linking failed.';
  } finally {
    outgoing.settling = false;
  }
};

// The owner saw the same code on both and pressed Codes match here.
const matchOutgoing = async (state: PairingState, id: string) => {
  const outgoing = live(state, state.outgoing);

  if (!outgoing || outgoing.id !== id || outgoing.state !== 'confirm')
    throw refuse('That link request has ended.');

  outgoing.matched = true;
  outgoing.state = 'waiting';
  await settle(state, outgoing);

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
    // Shown only once the other side revealed its nonce, with the digits it shows too.
    incoming: waiting(state).flatMap((item) =>
      item.expected && item.answer !== 'denied' ? [sideOf({ ...item, code: item.expected })] : [],
    ),
  };
};

const requested = async (
  state: PairingState,
  step: Extract<Step, { step: 'request' }>,
  client: string,
): Promise<Answer> => {
  const own = await state.options.own();

  // Its version says which side is behind, so the owner hears which Visor to update.
  if ((step.version ?? 0) < LINK_VERSION)
    return { status: 409, body: { error: `Update this Visor to link with ${own.name}.` } };

  if (step.version !== undefined && step.version > LINK_VERSION)
    return {
      status: 409,
      body: { error: `${own.name} runs an older Visor. Update it to link with it.` },
    };

  if (state.options.link.view().linked)
    return {
      status: 409,
      body: { error: 'It is linked to a group already. Remove it from that group first.' },
    };

  const self = await state.options.self();

  if (!self)
    return { status: 409, body: { error: "It isn't sharing with Visor's own certificates." } };

  // One request waits at a time, so the owner never has to tell two apart. A client asking again
  // takes its own place, whatever address it names; any other waits until that one ends.
  const pending = waiting(state).some(
    (item) => item.client !== client && item.answer !== 'denied' && item.state !== 'failed',
  );

  if (pending)
    return {
      status: 429,
      body: { error: 'Another Visor is asking to link. Try again in a few minutes.' },
    };

  const mine = nonce();
  const id = nonce();

  state.incoming = [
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
    },
  ];

  return {
    status: 200,
    body: { id, ca: self.ca, nonce: mine, ...own, version: LINK_VERSION },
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

  // Under one tag and at most twice a minute, with the digits to compare.
  if (state.allowNotice())
    state.options.notify({
      title: `${incoming.name} wants to link`,
      body: `Code ${incoming.expected}. Approve it in Visor if ${incoming.name} shows the same code.`,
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

  if (step.step === 'answered') {
    const outgoing = live(state, state.outgoing);

    if (!outgoing || !sameText(outgoing.id, step.id))
      return { status: 404, body: { error: 'That link request has ended.' } };

    // Answered at once: settling runs through the other side's join, longer than its call waits.
    void settle(state, outgoing);

    return { status: 200, body: { ok: true } };
  }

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

  if (step.step === 'check') return { status: 200, body: { answer: incoming.answer ?? 'pending' } };

  if (incoming.answer !== 'approved' || incoming.state !== 'waiting')
    return { status: 409, body: { error: 'Approve it on that Visor first.' } };

  await join(state, incoming, step.invite);

  return { status: 200, body: { ok: true } };
};

// The owner compared the digits each side shows and answered. The side that asked hears it was
// answered and asks which way.
const answered = async (state: PairingState, id: string, answer: 'approved' | 'denied') => {
  const incoming = waiting(state).find((item) => item.id === id);

  if (!incoming?.expected || incoming.state !== 'confirm' || incoming.answer)
    throw refuse('That link request has ended.');

  incoming.answer = answer;

  if (answer === 'approved') incoming.state = 'waiting';

  // Unpinned like the first step: it carries nothing the other side takes on its word, and one
  // linked by a public address serves a certificate its own authority didn't issue.
  try {
    await send(state, incoming.url, { step: 'answered', id });
  } catch {
    // It still finishes once its owner presses Codes match there, which asks this one.
    if (incoming.state === 'waiting')
      incoming.error = `${incoming.name} couldn't be reached yet. Press Codes match on it to finish.`;
  }

  return view(state);
};

/**
 * Linking with a matching code. The owner picks a Visor from Nearby, and both show the same six
 * digits; the owner presses Codes match here and Approve on the one picked, in either order, and
 * it then joins this one's group through the usual invite, with each side's certificate authority pinned rather than installed. One request
 * waits at a time, for the owner to answer from any signed-in tab or the notification.
 */
export const createPairing = (options: PairingOptions) => {
  const now = options.now ?? Date.now;

  const state: PairingState = {
    options,
    now,
    incoming: [],
    allow: createRateLimit(REQUESTS_PER_MINUTE, now),
    allowClient: createClientLimit(CLIENT_REQUESTS_PER_MINUTE, now),
    allowNotice: createRateLimit(NOTICES_PER_MINUTE, now),
  };

  return {
    view: () => view(state),
    start: (row: NearbyRow) => start(state, row),
    receive: (input: unknown, client: string) => receive(state, input, client),
    /** The owner saw the same digits on both, on the Visor that asked. */
    match: (id: string) => matchOutgoing(state, id),
    /** The owner saw the same digits on the Visor that asked, and approved. */
    approve: (id: string) => answered(state, id, 'approved'),
    deny: (id: string) => answered(state, id, 'denied'),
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
