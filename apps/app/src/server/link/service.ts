import { getLogger } from '@logtape/logtape';
import type {
  ExtensionLinkedOperation,
  ExtensionLinkedRequest,
} from '@visor/shared/browser-extension-linked';
import type { PaneOperation, PaneRequest } from '@visor/shared/browser-pane-relay';
import {
  isSafeNext,
  LINK_ACCEPT_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_DISMISSALS_PATH,
  LINK_NOW_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_PATH,
  LINK_TODO_PATH,
  LinkClaimSchema,
  LinkedItemsSchema,
  linkedSignInPage,
  type LinkSync,
  type LinkView,
} from '@visor/shared/link';
import { type LinkedNeedsNow, SharedNeedsSchema } from '@visor/shared/linked-needs';
import type { LinkedRunBundleRequest, LinkedRunRequest } from '@visor/shared/linked-runs';
import type { LinkedTodoRequest } from '@visor/shared/linked-todos';
import { instanceHandle } from '@visor/shared/mentions';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { hashKey } from '@/server/auth/key-hash';
import { createAwayWatch } from '@/server/cache/away';
import { createPromiseCache } from '@/server/cache/promises';
import { createSerial } from '@/server/runtime/serialize';

import { createLinkedBackends } from './backends';
import { extensionRequest } from './browser-extension';
import {
  type Group,
  groupAuthority,
  inviteCode,
  isAuthority,
  linkOrigin,
  MAX_PINNED,
  memberFrom,
  newKey,
  parseInviteCode,
  parseLinkConfig,
  parseMember,
  takeInvite,
} from './config';
import { createLinkedFrameChats } from './frame-chats';
import { paneRequest } from './pane';
import { BRIEF_CALL_MS } from './peer-call';
import { createRecordSync, linkSync, RECORDS_BODY_BYTES } from './records';
import {
  adopt,
  call,
  callerOf,
  callToFile,
  exchangeBody,
  type LinkOptions,
  type LinkState,
  notice,
  others,
  parseExchange,
  pinnedTls,
  publicMember,
  save,
  signature,
  tick,
  trade,
  unlink,
} from './trade';

const logger = getLogger(['visor', 'link', 'service']);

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
  state.serial(async () => {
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

  const ca = typeof member?.ca === 'string' && isAuthority(member.ca) ? member.ca : undefined;

  return { token, member: parseMember(member), key: member?.key, ca };
};

const accept = (state: LinkState, input: unknown) =>
  state.serial(async () => {
    const current = state.config;
    const { token, member, key, ca } = joiningMember(input);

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
        { ...member, keyHash: hashKey(key), ...(ca ? { ca } : {}) },
      ],
      at: state.now(),
    };
    await save(state);
    await state.options.setInstances(others(current.group, current.self));

    return exchangeBody(current);
  });

// Joining takes the group's settings, and keeps this instance's own where the group has none.
// Linking with a matching code pins the other instance's authority for the call and after it.
const join = (
  state: LinkState,
  code: string | undefined,
  address: string | undefined,
  pin?: string,
) =>
  state.serial(async () => {
    if (state.config)
      throw new WorkflowControlError('invalid-request', 'Leave the current group first.');

    const self = httpsAddress(address, 'Open this instance at its HTTPS address to link it.');
    const { url, token } = parseInviteCode(code);
    const key = newKey();
    const ca = await state.options.authority?.();
    const member = { url: self, ...(await state.options.own()), ...(ca ? { ca } : {}), key };

    state.pin = pin;

    const remote = await call(state, url, LINK_ACCEPT_PATH, { token, member }, { signed: false })
      .then(parseExchange)
      .finally(() => {
        state.pin = undefined;
      });

    const set = Object.fromEntries(
      Object.entries(remote.shared).filter(([, entry]) => entry?.value !== null),
    );

    state.config = {
      self,
      key,
      group: remote.group,
      shared: {},
      invites: [],
      ...(pin ? { cas: [pin] } : {}),
    };
    await adopt(state, state.config, { group: remote.group, shared: set });
    await notice(state, state.config);
    await save(state);

    return view(state);
  });

// Pins another instance's authority, found when linking with a matching code.
const pin = (state: LinkState, ca: string) =>
  state.serial(async () => {
    const current = linked(state);

    current.cas = [...new Set([...(current.cas ?? []), ca])].slice(-MAX_PINNED);
    await save(state);
  });

// Another linked instance trades with this one.
const receive = (state: LinkState, headers: Headers, input: unknown) =>
  state.serial(async () => {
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
  await state.serial(async () => {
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
  state.serial(async () => {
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
/** How often linked instances trade their records. */
const RECORD_ROUND_MS = 30_000;

type Instance = LinkedNeedsNow[number]['instance'];

const askNow = async (state: LinkState, instance: Instance) => {
  const answer = await call(state, instance.url, LINK_NOW_PATH, {}, { timeoutMs: BRIEF_CALL_MS });
  const now = LinkedItemsSchema.safeParse(answer);
  const shared = SharedNeedsSchema.safeParse(answer).data;

  state.options.heardNow?.(instance.url, answer);

  return now.success
    ? {
        instance,
        items: now.data.items,
        ...(now.data.splits ? { splits: now.data.splits } : {}),
        ...(shared?.needs ? { needs: shared.needs } : {}),
        ...(shared?.hiding ? { hiding: shared.hiding } : {}),
        ...(shared?.complete !== undefined ? { complete: shared.complete } : {}),
      }
    : { instance, items: [], error: `${instance.name} sent an answer this instance can't read.` };
};

const otherInstance = (state: LinkState, url: string) =>
  state.config
    ? others(state.config.group, state.config.self).find((item) => item.url === url)
    : undefined;

// Its place in the group, which the log names it by.
const position = (state: LinkState, url: string) =>
  (state.config?.group.members.findIndex((member) => member.url === url) ?? -1) + 1;

// What the others have on now, each asked at once; one that doesn't answer says why. One that's
// away answers with why at once, and its watch asks it again until it's back.
const gatherNow = async (
  state: LinkState,
  away: ReturnType<typeof createAwayWatch>,
): Promise<LinkedNeedsNow> => {
  const current = state.config;

  if (!current) return [];

  return Promise.all(
    others(current.group, current.self).map(async (instance) => {
      const reason = away.reason(instance.url);

      if (reason) return { instance, items: [], error: reason };

      try {
        return await askNow(state, instance);
      } catch (error) {
        const missed = error instanceof Error ? error.message : `${instance.name} didn't answer.`;

        away.missed(instance.url, missed);

        return { instance, items: [], error: missed };
      }
    }),
  );
};

const cachedNow = (state: LinkState) => {
  const gathered = createPromiseCache<string, LinkedNeedsNow>({
    ttlMs: NOW_MS,
    now: state.now,
    cacheErrors: true,
  });

  const away = createAwayWatch({
    ask: async (url) => {
      const instance = otherInstance(state, url);

      if (!instance) return undefined;

      await askNow(state, instance);
      // The next poll asks one that's back, rather than showing it away for the rest of the cache.
      gathered.clear();

      return true;
    },
    changed: (url, gone) => {
      if (gone)
        logger.info('Linked instance {position} is away: {reason}', {
          position: position(state, url),
          reason: away.reason(url),
        });
      else logger.info('Linked instance {position} is back.', { position: position(state, url) });
    },
  });

  return {
    read: () =>
      gathered
        .read(JSON.stringify(state.config?.group), () => gatherNow(state, away))
        .then((entries) =>
          entries.filter((entry) =>
            state.config?.group.members.some((member) => member.url === entry.instance.url),
          ),
        ),
    close: away.close,
  };
};

/** The most a run's branch may weigh as a bundle, and how long it may take to arrive. */
const RUN_BUNDLE_BYTES = 512 * 1024 * 1024;
const RUN_BUNDLE_MS = 10 * 60_000;

/** Where linked instances hand each other chats and say how they're going. */
type PeerChatPath = typeof LINK_CHAT_PATH | typeof LINK_CHATS_PATH | typeof LINK_REPORT_PATH;

/** Calls to other linked instances about the chats and runs this one hands them. */
const peerCalls = (state: LinkState) => ({
  /**
   * Asks another linked instance to start or carry on a chat, or how the ones it started are
   * getting on, or tells it how one it asked for went.
   */
  ask: (url: string, path: PeerChatPath, body: unknown) =>
    call(state, member(state, url).url, path, body),
  /** Asks another linked instance to start, look at, message or stop a run of a split there. */
  askRun: (url: string, body: LinkedRunRequest) =>
    call(state, member(state, url).url, LINK_RUN_PATH, body),
  /**
   * Asks another linked instance to start a todo both hold, or how its work there stands, waiting
   * `timeoutMs` for it when given.
   */
  askTodo: (url: string, body: LinkedTodoRequest, timeoutMs?: number) =>
    call(state, member(state, url).url, LINK_TODO_PATH, body, timeoutMs ? { timeoutMs } : {}),
  /** Trades Needs you dismissals with another linked instance. */
  tradeDismissals: (url: string, body: object) =>
    call(state, member(state, url).url, LINK_DISMISSALS_PATH, body, {
      limit: RECORDS_BODY_BYTES,
      timeoutMs: BRIEF_CALL_MS,
    }),
  /** Asks another linked instance, briefly, whether it has a repository or could clone it. */
  askRepository: (url: string, body: { repository: string }) =>
    call(state, member(state, url).url, LINK_REPOSITORY_PATH, body, { timeoutMs: BRIEF_CALL_MS }),
  /**
   * Saves a run's branch from another linked instance to `dest` as a Git bundle; false when it
   * had no commits to send.
   */
  fetchRunBundle: (url: string, body: LinkedRunBundleRequest, dest: string) =>
    callToFile(state, member(state, url).url, LINK_RUN_BUNDLE_PATH, body, dest, {
      limit: RUN_BUNDLE_BYTES,
      timeoutMs: RUN_BUNDLE_MS,
    }),
});

/** Joining, leading and leaving the group, and trusting its members' authorities. */
const membership = (state: LinkState) => ({
  invite: ({ origin }: { origin?: string }) => invite(state, origin),
  accept: (input: unknown) => accept(state, input),
  join: ({ code, origin }: { code?: string; origin?: string }) => join(state, code, origin),
  /** Joins with an invite another instance sent after its owner confirmed the matching code. */
  joinPinned: (code: string, origin: string, ca: string) => join(state, code, origin, ca),
  pin: (ca: string) => pin(state, ca),
  /** Asks the instance holding the group's authority to issue this one's certificate. */
  askCertificate: (holder: string, body: unknown) =>
    call(state, member(state, holder).url, LINK_CERTIFICATE_PATH, body),
  receive: (headers: Headers, input: unknown) => receive(state, headers, input),
  setMaster: ({ url }: { url?: string }) => setMaster(state, url),
  remove: ({ url }: { url?: string }) => remove(state, url),
});

/** Who the other linked instances are, as calls to and from them need to know. */
const peerIdentity = (state: LinkState) => ({
  /** Where this instance's notices go: the leader, unless this is it. */
  forward: () => {
    const { config } = state;

    return config && config.group.master !== config.self
      ? {
          url: config.group.master,
          headers: signature(config),
          ...pinnedTls(state, config.group.master),
        }
      : undefined;
  },
  /** What a call to another linked instance trusts, with the authorities pinned on linking. */
  peerTls: (url: string) => pinnedTls(state, url),
  /** The group's certificate authority and the instance holding it, once one does. */
  groupAuthority: () => (state.config ? groupAuthority(state.config.group) : undefined),
  /** The linked instance sending a notice, if it is one. */
  sender: (headers: Headers) => callerOf(state, headers)?.url,
  /** The linked instance a call comes from, with its name. */
  caller: (headers: Headers) => {
    const found = callerOf(state, headers);

    return found ? publicMember(found) : undefined;
  },
  keyedCaller: (headers: Headers) => {
    const found = callerOf(state, headers);

    return found ? { url: found.url, keyHash: found.keyHash } : undefined;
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
});

/**
 * Linked instances: one leads, and every one keeps a copy of what they share, so each works on its
 * own when the leader is away. Whichever side changed a value last wins.
 */
export const createLinkService = (options: LinkOptions) => {
  const state: LinkState = {
    options,
    now: options.now ?? Date.now,
    rejected: new Map(),
    serial: createSerial(),
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  const backends = createLinkedBackends(state);
  const records = createRecordSync(state, () => tick(state));
  const onNow = cachedNow(state);

  return {
    start: async () => {
      state.config = parseLinkConfig(await options.row.read());
      void records.round();
      timer = setInterval(records.round, RECORD_ROUND_MS);
      timer.unref?.();
    },
    close: () => {
      clearInterval(timer);
      onNow.close();
    },
    view: () => view(state),
    backends: backends.all,
    extensionRequest: <O extends ExtensionLinkedOperation>(
      url: string,
      path: O,
      body: ExtensionLinkedRequest<NoInfer<O>>,
      signal?: AbortSignal,
    ) => extensionRequest(state, url, path, body, signal),
    paneRequest: <O extends PaneOperation>(
      url: string,
      operation: O,
      body: PaneRequest<NoInfer<O>>,
      signal?: AbortSignal,
    ) => paneRequest(state, url, operation, body, signal),
    restartBackend: backends.restart,
    peerStatus: backends.status,
    backendFor: backends.receive,
    ...membership(state),
    /** Turns the group's todo or calendar sync on or off, and trades straight away. */
    setSync: (choice: Partial<LinkSync>) => records.setSwitches(choice).then(() => view(state)),
    records: records.receive,
    heldReminders: records.held,
    /** A one-time sign-in here, for a linked instance the owner is switching from. */
    claim: (headers: Headers) =>
      options.issueClaim && callerOf(state, headers) ? { claim: options.issueClaim() } : undefined,
    signIn: ({ url, next }: { url?: string; next?: string }) => signIn(state, url, next),
    /** This instance's items on now and its own Needs you rows, for a linked instance asking. */
    nowFor: async (headers: Headers) =>
      options.nowItems && callerOf(state, headers) ? await options.nowItems() : undefined,
    ...createLinkedFrameChats(state),
    /** The other linked instances' items on now, asked again every few seconds at most. */
    linkedNow: onNow.read,
    ...peerIdentity(state),
    ...peerCalls(state),
  };
};

export type LinkService = ReturnType<typeof createLinkService>;
