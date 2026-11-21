import { createHash, randomBytes, timingSafeEqual, X509Certificate } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { readBoundedJson } from '@visor/shared/bounded-body';
import { plainFingerprint } from '@visor/shared/fingerprint';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
} from '@visor/shared/instances';
import { LINK_PAIR_PATH, type PairingSide, type PairingView } from '@visor/shared/link';
import { WorkflowControlError } from '@visor/shared/responses';
import { isOwnAddress } from '@visor/shared/sharing';
import * as z from 'zod';

import { isAuthority, parseInviteCode } from './config';
import { unreachable } from './trade';

const logger = getLogger(['visor', 'link', 'pairing']);

const INCOMING_MS = 3 * 60_000;
const OUTGOING_MS = 5 * 60_000;
const CALL_MS = 10_000;
const BODY_BYTES = 32_768;
const REQUESTS_PER_MINUTE = 20;

type Own = { name: string; color?: string; icon?: string };

export type PairingOptions = {
  /** Where others reach this instance, and the authority its certificate is from. */
  self: () => Promise<{ url: string; ca: string } | undefined>;
  own: () => Promise<Own>;
  /** Who holds the group's authority, when it isn't this instance. */
  holder: () => Promise<string | undefined>;
  /** A Visor found nearby, by its id. */
  found: (id: string) => Promise<{ url: string; ca?: string } | undefined>;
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

const fingerprint = (pem: string) => new X509Certificate(pem).fingerprint256;

const sha256 = (text: string) => createHash('sha256').update(text).digest();

/**
 * The six digits both owners compare, worked out from both authorities and both nonces. Each side
 * commits to its nonce before seeing the other's, so a device in between can't pick its own to
 * make the codes match.
 */
export const matchingCode = (
  responderCa: string,
  initiatorCa: string,
  initiatorNonce: string,
  responderNonce: string,
) =>
  String(
    sha256(
      [
        'visor-link-1',
        fingerprint(responderCa),
        fingerprint(initiatorCa),
        initiatorNonce,
        responderNonce,
      ].join('|'),
    ).readUInt32BE(0) % 1_000_000,
  ).padStart(6, '0');

const NonceSchema = z.string().regex(/^[0-9a-f]{32}$/);
const AuthoritySchema = z.string().max(8192).refine(isAuthority);

const FromSchema = z.object({
  url: z.string().max(2048).refine(isOwnAddress),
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
  }),
  z.object({ step: z.literal('reveal'), id: NonceSchema, nonce: NonceSchema }),
  z.object({
    step: z.literal('confirm'),
    id: NonceSchema,
    invite: z.string().max(4096),
    holder: z.string().max(2048).refine(isOwnAddress),
  }),
  z.object({ step: z.literal('cancel'), id: NonceSchema }),
]);

const RequestAnswerSchema = z.object({
  id: NonceSchema,
  ca: AuthoritySchema,
  nonce: NonceSchema,
  name: InstanceNameSchema,
});

type Incoming = Omit<PairingSide, 'state'> & {
  state: PairingSide['state'];
  ca: string;
  commit: string;
  nonce: string;
  until: number;
  confirmed: boolean;
  invite?: { code: string; holder: string };
};

type Outgoing = PairingSide & { ca: string; until: number };

/** What another instance's step gets back. */
type Answer = { status: 200 | 400 | 403 | 404 | 409 | 429; body: object };

type PairingState = {
  options: PairingOptions;
  now: () => number;
  incoming?: Incoming;
  outgoing?: Outgoing;
  requests: number[];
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

const live = <T extends { until: number; state: PairingSide['state'] }>(
  state: PairingState,
  side: T | undefined,
) => (side && side.until > state.now() ? side : undefined);

// The first step goes out before either side trusts the other, so it carries nothing secret, and
// what comes back counts only once both owners see the same code. Every later step is pinned.
const send = async (state: PairingState, url: string, body: unknown, ca?: string) => {
  const response = await (state.options.fetch ?? fetch)(`${url}${LINK_PAIR_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    tls: ca ? { ca: [ca] } : { rejectUnauthorized: false },
    signal: AbortSignal.timeout(CALL_MS),
  }).catch((error: unknown) => {
    throw unreachable(url, error);
  });

  const value = await readBoundedJson(response.body, { limit: BODY_BYTES }).catch(() => undefined);
  const error = z.object({ error: z.string().max(300) }).safeParse(value);

  if (!response.ok)
    throw new WorkflowControlError(
      'invalid-request',
      error.success ? error.data.error : `${new URL(url).host} didn't take the link request.`,
    );

  return value;
};

const start = async (state: PairingState, id: string) => {
  const { options } = state;
  const [found, self, own] = await Promise.all([options.found(id), options.self(), options.own()]);

  if (!found) throw refuse("That Visor isn't sharing on this network any more.");

  if (!self)
    throw refuse("Turn on Share on this network with Visor's own certificates to link by code.");

  if (options.link.view().members?.some((member) => member.url === found.url))
    throw refuse("It's linked already.");

  const mine = nonce();

  const answer = RequestAnswerSchema.parse(
    await send(state, found.url, {
      step: 'request',
      from: { url: self.url, ...own },
      ca: self.ca,
      commit: sha256(mine).toString('hex'),
    }),
  );

  if (found.ca && plainFingerprint(fingerprint(answer.ca)) !== found.ca)
    throw refuse("That Visor's certificate isn't the one it advertised.");

  await send(state, found.url, { step: 'reveal', id: answer.id, nonce: mine }, answer.ca);

  state.outgoing = {
    id: answer.id,
    name: answer.name,
    url: found.url,
    ca: answer.ca,
    code: matchingCode(answer.ca, self.ca, mine, answer.nonce),
    state: 'confirm',
    until: state.now() + OUTGOING_MS,
  };

  return view(state);
};

// The owner here saw the same code: send the other an invite to this group, pinned to its authority.
const confirmOutgoing = async (state: PairingState, id: string) => {
  const outgoing = live(state, state.outgoing);
  const self = await state.options.self();

  if (!outgoing || outgoing.id !== id || outgoing.state !== 'confirm' || !self)
    throw refuse('That link request has ended.');

  const { code } = await state.options.link.invite({ origin: self.url });

  await state.options.link.pin(outgoing.ca);
  await send(
    state,
    outgoing.url,
    { step: 'confirm', id, invite: code, holder: (await state.options.holder()) ?? self.url },
    outgoing.ca,
  );
  outgoing.state = 'waiting';

  return view(state);
};

// Joins once both owners confirmed: the one here, and the other by sending its invite.
const joinIfBoth = async (state: PairingState, incoming: Incoming) => {
  const self = await state.options.self();

  if (!incoming.confirmed || !incoming.invite || incoming.state !== 'confirm' || !self) return;

  incoming.state = 'waiting';

  try {
    // Only an invite to the instance whose code the owner checked.
    if (parseInviteCode(incoming.invite.code).url !== incoming.url)
      throw refuse("The invite isn't from the instance that asked to link.");

    await state.options.link.joinPinned(incoming.invite.code, self.url, incoming.ca);
    incoming.state = 'linked';
    void state.options.adoptGroup(incoming.invite.holder).catch((error: unknown) => {
      logger.warning("The group's certificate could not be fetched: {error}", { error });
    });
  } catch (error) {
    incoming.state = 'failed';
    incoming.error = error instanceof Error ? error.message : 'Linking failed.';
  }
};

const view = (state: PairingState): PairingView => {
  const outgoing = live(state, state.outgoing);
  const incoming = live(state, state.incoming);

  if (
    outgoing?.state === 'waiting' &&
    state.options.link.view().members?.some((member) => member.url === outgoing.url)
  )
    outgoing.state = 'linked';

  return {
    ...(outgoing ? { outgoing: sideOf(outgoing) } : {}),
    // Its code shows only once the other side revealed its nonce.
    ...(incoming?.code ? { incoming: sideOf(incoming) } : {}),
  };
};

const tooMany = (state: PairingState) => {
  const now = state.now();

  state.requests = state.requests.filter((at) => at > now - 60_000);

  if (state.requests.length >= REQUESTS_PER_MINUTE) return true;

  state.requests.push(now);

  return false;
};

const requested = async (
  state: PairingState,
  step: Extract<z.infer<typeof StepSchema>, { step: 'request' }>,
): Promise<Answer> => {
  const current = live(state, state.incoming);

  if (current && current.state !== 'linked' && current.url !== step.from.url)
    return {
      status: 409,
      body: { error: 'Another link request is waiting. Try again in a few minutes.' },
    };

  if (state.options.link.view().linked)
    return {
      status: 409,
      body: { error: 'It is linked to a group already. Remove it from that group first.' },
    };

  const self = await state.options.self();

  if (!self)
    return { status: 409, body: { error: "It isn't sharing with Visor's own certificates." } };

  const mine = nonce();
  const id = nonce();

  state.incoming = {
    id,
    ...step.from,
    ca: step.ca,
    commit: step.commit,
    nonce: mine,
    state: 'confirm',
    until: state.now() + INCOMING_MS,
    confirmed: false,
  };

  return {
    status: 200,
    body: { id, ca: self.ca, nonce: mine, name: (await state.options.own()).name },
  };
};

const revealed = async (
  state: PairingState,
  incoming: Incoming,
  theirs: string,
): Promise<Answer> => {
  const self = await state.options.self();

  if (!self || !sameText(sha256(theirs).toString('hex'), incoming.commit)) {
    state.incoming = undefined;

    return { status: 403, body: { error: "The link request didn't check out." } };
  }

  incoming.code = matchingCode(self.ca, incoming.ca, theirs, incoming.nonce);
  state.options.notify({
    title: `Link with ${incoming.name}?`,
    body: `Check the code matches on ${incoming.name}: ${incoming.code.slice(0, 3)} ${incoming.code.slice(3)}`,
    path: '/settings/instances',
    tag: `link ${incoming.id}`,
  });

  return { status: 200, body: { ok: true } };
};

/** Another instance's step, unauthenticated, so it's limited and checked before anything else. */
const receive = async (state: PairingState, input: unknown): Promise<Answer> => {
  if (tooMany(state))
    return { status: 429, body: { error: 'Too many link requests. Try again in a minute.' } };

  const parsed = StepSchema.safeParse(input);

  if (!parsed.success) return { status: 400, body: { error: 'Send a link request Visor reads.' } };

  const step = parsed.data;

  if (step.step === 'request') return requested(state, step);

  const incoming = live(state, state.incoming);

  if (!incoming || !sameText(incoming.id, step.id))
    return { status: 404, body: { error: 'That link request has ended.' } };

  if (step.step === 'cancel') {
    state.incoming = undefined;

    return { status: 200, body: { ok: true } };
  }

  if (step.step === 'reveal')
    return incoming.code
      ? { status: 409, body: { error: 'Already revealed.' } }
      : revealed(state, incoming, step.nonce);

  if (!incoming.code) return { status: 409, body: { error: 'Reveal the code first.' } };

  incoming.invite = { code: step.invite, holder: step.holder };
  await joinIfBoth(state, incoming);

  return { status: 200, body: { ok: true } };
};

/**
 * Linking with a matching code. The owner picks a Visor from Nearby; both show the same six digits,
 * and once both owners confirm, the one picked joins this one's group through the usual invite,
 * with each side's certificate authority pinned rather than installed.
 */
export const createPairing = (options: PairingOptions) => {
  const state: PairingState = { options, now: options.now ?? Date.now, requests: [] };

  return {
    view: () => view(state),
    start: (id: string) => start(state, id),
    receive: (input: unknown) => receive(state, input),
    confirm: async (id: string) => {
      const incoming = live(state, state.incoming);

      if (incoming?.id === id && incoming.code) {
        incoming.confirmed = true;
        await joinIfBoth(state, incoming);

        return view(state);
      }

      return confirmOutgoing(state, id);
    },
    cancel: async (id: string) => {
      const outgoing = live(state, state.outgoing);

      if (outgoing?.id === id) {
        state.outgoing = undefined;
        await send(state, outgoing.url, { step: 'cancel', id }, outgoing.ca).catch(() => undefined);
      }

      if (state.incoming?.id === id) state.incoming = undefined;

      return view(state);
    },
  };
};
