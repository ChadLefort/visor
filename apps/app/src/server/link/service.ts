import { getLogger } from '@logtape/logtape';
import type {
  ExtensionLinkedOperation,
  ExtensionLinkedRequest,
} from '@visor/shared/browser-extension-linked';
import {
  isSafeNext,
  LINK_ACCEPT_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_INSTANCE_HEADER,
  LINK_NOW_PATH,
  LINK_REPORT_PATH,
  LinkClaimSchema,
  LinkedItemsSchema,
  type LinkedNow,
  linkedSignInPage,
  type LinkSync,
  type LinkView,
} from '@visor/shared/link';
import { instanceHandle } from '@visor/shared/mentions';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { hashKey } from '@/server/auth/key-hash';
import { createPromiseCache } from '@/server/cache/promises';

import { createLinkedBackends } from './backends';
import { extensionRequest } from './browser-extension';
import {
  type Group,
  inviteCode,
  linkOrigin,
  memberFrom,
  newKey,
  parseInviteCode,
  parseLinkConfig,
  parseMember,
  takeInvite,
} from './config';
import { createLinkedFrameChats } from './frame-chats';
import { createRecordSync, linkSync } from './records';
import {
  adopt,
  call,
  exchangeBody,
  type LinkOptions,
  type LinkState,
  notice,
  others,
  parseExchange,
  publicMember,
  save,
  serial,
  tick,
  trade,
  unlink,
} from './trade';

const logger = getLogger(['visor', 'link', 'service']);

export type { FieldStore } from './trade';

const INVITE_MS = 10 * 60_000;

const linked = (state: LinkState) => {
  if (!state.config)
    throw new WorkflowControlError('invalid-request', 'This instance isn’t linked yet.');

  return state.config;
};

const view = ({ config }: LinkState): LinkView =>
  config
    ? {
        linked: true,
        self: config.self,
        master: config.group.master,
        members: config.group.members.map(publicMember),
        sync: linkSync(config),
      }
    : { linked: false };

const httpsAddress = (address: string | undefined, message: string) => {
  const self = linkOrigin(address);

  if (!self) throw new WorkflowControlError('invalid-request', message);

  return self;
};

// The first invite starts a group with this instance leading it.
const startGroup = async (state: LinkState, address: string | undefined) => {
  const self = httpsAddress(
    address,
    'Open this instance at its HTTPS address to link others to it.',
  );

  const key = newKey();

  state.config = {
    self,
    key,
    group: {
      master: self,
      members: [{ url: self, ...(await state.options.own()), keyHash: hashKey(key) }],
      at: state.now(),
    },
    shared: {},
    invites: [],
  };
  await notice(state, state.config);

  return state.config;
};

const invite = (state: LinkState, address: string | undefined) =>
  serial(state, async () => {
    const config = state.config ?? (await startGroup(state, address));
    const token = newKey();

    config.invites = [
      ...config.invites.filter((item) => item.until > state.now()),
      { hash: hashKey(token), until: state.now() + INVITE_MS },
    ];
    await save(state);

    return { code: inviteCode(config.self, token) };
  });

// Anything missing or malformed reads as not sent, so a bad invite answers as a used-up one.
const JoiningSchema = z
  .object({
    token: z.string().optional().catch(undefined),
    member: z
      .looseObject({ key: z.string().optional().catch(undefined) })
      .optional()
      .catch(undefined),
  })
  .catch({});

// Another instance joins with a token from an invite here and the key it made for itself.
const joiningMember = (input: unknown) => {
  const { token, member } = JoiningSchema.parse(input);

  return { token, member: parseMember(member), key: member?.key };
};

const accept = (state: LinkState, input: unknown) =>
  serial(state, async () => {
    const current = state.config;
    const { token, member, key } = joiningMember(input);

    // Checked first, so a bad address doesn't use up the invite.
    if (current && (!member || !key || member.url === current.self))
      throw new WorkflowControlError('invalid-request', 'Send the joining instance’s address.');

    if (!current || !member || !key || !takeInvite(current, token, state.now())) {
      await save(state);

      return undefined;
    }

    await notice(state, current);
    current.group = {
      ...current.group,
      members: [
        ...current.group.members.filter((item) => item.url !== member.url),
        { ...member, keyHash: hashKey(key) },
      ],
      at: state.now(),
    };
    await save(state);
    await state.options.setInstances(others(current.group, current.self));

    return exchangeBody(current);
  });

// Joining takes the group's settings, and keeps this instance's own where the group has none.
const join = (state: LinkState, code: string | undefined, address: string | undefined) =>
  serial(state, async () => {
    if (state.config)
      throw new WorkflowControlError('invalid-request', 'Leave the current group first.');

    const self = httpsAddress(address, 'Open this instance at its HTTPS address to link it.');
    const { url, token } = parseInviteCode(code);
    const key = newKey();
    const member = { url: self, ...(await state.options.own()), key };

    const remote = parseExchange(
      await call(state, url, LINK_ACCEPT_PATH, { token, member }, { signed: false }),
    );

    const set = Object.fromEntries(
      Object.entries(remote.shared).filter(([, entry]) => entry?.value !== null),
    );

    state.config = { self, key, group: remote.group, shared: {}, invites: [] };
    await adopt(state, state.config, { group: remote.group, shared: set });
    await notice(state, state.config);
    await save(state);

    return view(state);
  });

// Another linked instance trades with this one.
const receive = (state: LinkState, headers: Headers, input: unknown) =>
  serial(state, async () => {
    const current = state.config;

    if (!current || !memberFrom(current.group, headers)) return undefined;

    await notice(state, current);
    await adopt(state, current, parseExchange(input));

    if (state.config) await save(state);

    return state.config ? exchangeBody(state.config) : undefined;
  });

const changeGroup = async (state: LinkState, change: (group: Group) => Group) => {
  const current = linked(state);

  current.group = { ...change(current.group), at: state.now() };
  await save(state);
  await state.options.setInstances(others(current.group, current.self));

  return current;
};

const member = (state: LinkState, url: string | undefined) => {
  const found = linked(state).group.members.find((item) => item.url === url);

  if (!found)
    throw new WorkflowControlError('invalid-request', 'Choose one of the linked instances.');

  return found;
};

const setMaster = async (state: LinkState, url: string | undefined) => {
  await serial(state, async () => {
    const next = member(state, url).url;
    const previous = linked(state).group.master;
    const current = await changeGroup(state, (group) => ({ ...group, master: next }));

    // The one that led hears it now, so it stops trading with everyone as if it still did.
    if (previous !== next && previous !== current.self)
      await trade(state, current, previous).catch(() => {
        logger.debug('The former link leader could not be notified.');
      });
  });
  await tick(state);

  return view(state);
};

// Takes an instance out of the group, this one included; the leader has to hand over first.
const remove = (state: LinkState, url: string | undefined) =>
  serial(state, async () => {
    const removed = member(state, url).url;

    if (removed === linked(state).group.master)
      throw new WorkflowControlError(
        'invalid-request',
        'Choose another instance to lead before removing this one.',
      );

    const current = await changeGroup(state, (group) => ({
      ...group,
      members: group.members.filter((item) => item.url !== removed),
    }));

    // The removed one hears it straight away, so it stops calling, and the leader hears too so the
    // rest learn from it. Leaving here then forgets the group.
    if (removed !== current.self)
      await trade(state, current, removed).catch(() => {
        logger.debug('The removed link member could not be notified.');
      });

    if (current.self !== current.group.master)
      await trade(state, current, current.group.master).catch(() => {
        logger.debug('The link leader could not be notified of a removal.');
      });

    if (removed === current.self) await unlink(state);

    return view(state);
  });

// A page on the other instance to land on after signing in, like a chat; anything else is home.
const landing = (next: string | undefined) => (next && isSafeNext(next) ? next : undefined);

// Where to open another linked instance so the owner arrives signed in.
const signIn = async (state: LinkState, url: string | undefined, next?: string) => {
  const target = member(state, url);

  if (target.url === linked(state).self)
    throw new WorkflowControlError('invalid-request', 'Choose one of the other linked instances.');

  const value = LinkClaimSchema.safeParse(await call(state, target.url, LINK_CLAIM_PATH, {}));

  if (!value.success)
    throw new WorkflowControlError('unavailable', `${target.name} didn't sign you in.`);

  const page = landing(next);

  return {
    url: `${target.url}${linkedSignInPage(value.data.claim, page)}`,
  };
};

const NOW_MS = 10_000;
/** How long another instance has to say what it has on now: the sidebar polls, and waits on it. */
const NOW_CALL_MS = 2500;
/** How long one that didn't answer is taken to be away before it's asked again. */
const AWAY_MS = 30_000;

type Instance = LinkedNow[number]['instance'];

/** Why each instance that didn't answer is away, since when, and whether it's being asked again. */
type Away = Map<string, { at: number; error: string; asking?: boolean }>;

const askNow = async (state: LinkState, instance: Instance) => {
  const now = LinkedItemsSchema.safeParse(
    await call(state, instance.url, LINK_NOW_PATH, {}, { timeoutMs: NOW_CALL_MS }),
  );

  return now.success
    ? { instance, items: now.data.items }
    : { instance, items: [], error: `${instance.name} sent an answer this instance can't read.` };
};

// One that doesn't answer is remembered as away, and one that does is forgotten.
const ask = async (state: LinkState, away: Away, instance: Instance) => {
  try {
    const entry = await askNow(state, instance);

    away.delete(instance.url);

    return entry;
  } catch (error) {
    const reason = error instanceof Error ? error.message : `${instance.name} didn't answer.`;

    away.set(instance.url, { at: state.now(), error: reason });

    return { instance, items: [], error: reason };
  }
};

// What the others have on now, each asked at once; one that doesn't answer says why. One known to
// be away answers with why at once, and is asked again behind the answer once it's been a while.
const gatherNow = async (state: LinkState, away: Away): Promise<LinkedNow> => {
  const current = state.config;

  if (!current) return [];

  return Promise.all(
    others(current.group, current.self).map(async (instance) => {
      const known = away.get(instance.url);

      if (!known) return ask(state, away, instance);

      if (!known.asking && state.now() - known.at >= AWAY_MS) {
        known.asking = true;
        void ask(state, away, instance);
      }

      return { instance, items: [], error: known.error };
    }),
  );
};

const cachedNow = (state: LinkState) => {
  const gathered = createPromiseCache<string, LinkedNow>({
    ttlMs: NOW_MS,
    now: state.now,
    cacheErrors: true,
  });

  const away: Away = new Map();

  return () =>
    gathered
      .read(JSON.stringify(state.config?.group), () => gatherNow(state, away))
      .then((entries) =>
        entries.filter((entry) =>
          state.config?.group.members.some((member) => member.url === entry.instance.url),
        ),
      );
};

/** Where linked instances hand each other chats and say how they're going. */
type PeerChatPath = typeof LINK_CHAT_PATH | typeof LINK_CHATS_PATH | typeof LINK_REPORT_PATH;

/**
 * Linked instances: one leads, and every one keeps a copy of what they share, so each works on its
 * own when the leader is away. Whichever side changed a value last wins.
 */
export const createLinkService = (options: LinkOptions) => {
  const state: LinkState = {
    options,
    now: options.now ?? Date.now,
    rejected: new Map(),
    running: Promise.resolve(),
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  const backends = createLinkedBackends(state);
  const records = createRecordSync(state, () => tick(state));

  return {
    start: async () => {
      state.config = parseLinkConfig(await options.row.read());
      void records.round();
      timer = setInterval(records.round, 30_000);
      timer.unref?.();
    },
    close: () => clearInterval(timer),
    view: () => view(state),
    backends: backends.all,
    extensionRequest: <O extends ExtensionLinkedOperation>(
      url: string,
      path: O,
      body: ExtensionLinkedRequest<NoInfer<O>>,
      signal?: AbortSignal,
    ) => extensionRequest(state, url, path, body, signal),
    restartBackend: backends.restart,
    backendFor: backends.receive,
    invite: ({ origin }: { origin?: string }) => invite(state, origin),
    accept: (input: unknown) => accept(state, input),
    join: ({ code, origin }: { code?: string; origin?: string }) => join(state, code, origin),
    receive: (headers: Headers, input: unknown) => receive(state, headers, input),
    setMaster: ({ url }: { url?: string }) => setMaster(state, url),
    /** Turns the group's to-do or calendar sync on or off, and trades straight away. */
    setSync: (choice: Partial<LinkSync>) => records.setSwitches(choice).then(() => view(state)),
    records: records.receive,
    heldReminders: records.held,
    remove: ({ url }: { url?: string }) => remove(state, url),
    /** A one-time sign-in here, for a linked instance the owner is switching from. */
    claim: (headers: Headers) =>
      state.config && options.issueClaim && memberFrom(state.config.group, headers)
        ? { claim: options.issueClaim() }
        : undefined,
    signIn: ({ url, next }: { url?: string; next?: string }) => signIn(state, url, next),
    /** This instance's items on now, for a linked instance asking. */
    nowFor: async (headers: Headers) =>
      state.config && options.nowItems && memberFrom(state.config.group, headers)
        ? { items: await options.nowItems() }
        : undefined,
    ...createLinkedFrameChats(state),
    /** The other linked instances' items on now, asked again every few seconds at most. */
    linkedNow: cachedNow(state),
    /** Where this instance's notices go: the leader, unless this is it. */
    forward: () => {
      const { config } = state;

      return config && config.group.master !== config.self
        ? {
            url: config.group.master,
            headers: { Authorization: `Bearer ${config.key}`, [LINK_INSTANCE_HEADER]: config.self },
          }
        : undefined;
    },
    /** The linked instance sending a notice, if it is one. */
    sender: (headers: Headers) =>
      state.config ? memberFrom(state.config.group, headers)?.url : undefined,
    /** The linked instance a call comes from, with its name. */
    caller: (headers: Headers) => {
      const found = state.config && memberFrom(state.config.group, headers);

      return found ? publicMember(found) : undefined;
    },
    /** Another linked instance, by its address or its name as the owner mentions it. */
    other: (name: string) => {
      const { config } = state;
      const handle = instanceHandle(name.replace(/^@/, ''));

      return config
        ? others(config.group, config.self).find(
            (item) => item.url === name || instanceHandle(item.name) === handle,
          )
        : undefined;
    },
    /**
     * Asks another linked instance to start or carry on a chat, or how the ones it started are
     * getting on, or tells it how one it asked for went.
     */
    ask: (url: string, path: PeerChatPath, body: unknown) =>
      call(state, member(state, url).url, path, body),
  };
};

export type LinkService = ReturnType<typeof createLinkService>;
