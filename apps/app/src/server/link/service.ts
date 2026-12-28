import { getLogger } from '@logtape/logtape';
import { instanceHandle } from '@visor/shared/composer/mentions';
import type {
  FromVmBundleRequest,
  FromVmRequest,
  LINK_REPORT_PATH,
  LinkSync,
  LinkView,
  VmBundleRequest,
  VmPath,
  VmRequest,
} from '@visor/shared/link/link';
import {
  isSafeNext,
  LINK_ACCEPT_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_DISMISSALS_PATH,
  LINK_FROM_VM_BUNDLE_PATH,
  LINK_FROM_VM_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_SYNC_PATH,
  LINK_TODO_PATH,
  LINK_USAGE_PATH,
  LINK_VERSION,
  LINK_VM_BUNDLE_PATH,
  LINK_VM_PATH,
  LinkClaimSchema,
  linkedSignInPage,
} from '@visor/shared/link/link';
import type { LinkedUsageRequest } from '@visor/shared/models/usage-history';
import {
  PUSH_CLEARED_PATH,
  PUSH_DESK_PATH,
  PUSH_DESKTOP_PATH,
  PUSH_RELAY_PATH,
  PushDeskSchema,
  PushDesktopAnswerSchema,
} from '@visor/shared/notifications/push';
import type { PushCleared, RelayedNotice, ShownNotice } from '@visor/shared/notifications/push';
import { parseRequest, RequestError } from '@visor/shared/responses';
import * as z from 'zod';

import { hashKey } from '~/server/auth/key-hash';
import type { PaneOperation, PaneRequest } from '~/server/browser/relay/pane-relay';
import { createPromiseCache } from '~/server/cache/promises';
import type { LinkedRunBundleRequest } from '~/server/orchestration/linked-runs';
import { createSerial } from '~/server/runtime/serialize';
import type { LinkedTodoRequest } from '~/server/todos/linked-todos';

import { createLinkedBackends } from './backends';
import { extensionRequest } from './browser-extension';
import {
  inviteCode,
  MAX_PINNED,
  newToken,
  parseInviteCode,
  parseLinkConfig,
  takeInvite,
} from './config';
import type { LinkConfig } from './config';
import type { ExtensionLinkedOperation, ExtensionLinkedRequest } from './extension-operations';
import { createLinkedFrameChats } from './frame-chats';
import {
  groupAuthority,
  handOff,
  linkOrigin,
  parseJoining,
  publicMember,
  sealGroup,
  signedByItsLeader,
} from './group-document';
import type { Group, LinkCaller, Member } from './group-document';
import { createInStep } from './in-step';
import { createFollowerLines, createLeaderLine } from './line';
import { createLinkedNow, otherInstance, peersOf, vmsOf } from './linked-now';
import { paneRequest } from './pane';
import { BRIEF_CALL_MS, PEER_CALL_MS } from './peer-call';
import { linkSync, RECORDS_BODY_BYTES } from './records';
import { createNonces, newSigningKeys } from './signing';
import {
  adopt,
  call,
  callForBundle,
  claimed,
  describe,
  describeMember,
  exchangeBody,
  freeHost,
  leads,
  notice,
  others,
  parseExchange,
  pinnedTls,
  save,
  stillMember,
  trade,
  unlink,
  verifiedCaller,
} from './trade';
import type { Exchange, LinkOptions, LinkState, ReceivedCall } from './trade';

const logger = getLogger(['visor', 'link', 'service']);

const INVITE_MS = 10 * 60_000;

const linked = (state: LinkState) => {
  if (!state.config) {
    throw new RequestError('invalid-request', 'This instance isn’t linked yet.');
  }

  return state.config;
};

const view = (state: LinkState): LinkView => {
  const { config } = state;
  const vms = vmsOf(state);
  const forVms = state.options.forVms?.({ machines: peersOf(state), vms });
  const seen = { ...(vms.length ? { vms } : {}), ...(forVms ? { forVms } : {}) };

  return config
    ? {
        linked: true,
        self: config.self,
        master: config.group.master,
        members: config.group.members.map(publicMember),
        sync: linkSync(config),
        ...seen,
      }
    : { linked: false, ...seen };
};

const httpsAddress = (address: string | undefined, message: string) => {
  const self = linkOrigin(address);

  if (!self) throw new RequestError('invalid-request', message);

  return self;
};

const startGroup = async (state: LinkState, address: string | undefined) => {
  const self = httpsAddress(
    address,
    'Open this instance at its HTTPS address to link others to it.',
  );

  const signing = newSigningKeys();

  state.config = {
    self,
    signing,
    group: sealGroup(signing, {
      master: self,
      members: [{ url: self, key: signing.publicKey, ...(await describe(state, self)) }],
      version: 1,
      handoffs: [],
    }),
    shared: {},
    invites: [],
  };
  await notice(state, state.config);

  return state.config;
};

const invite = (state: LinkState, address: string | undefined) =>
  state.serial(async () => {
    const config = state.config ?? (await startGroup(state, address));
    const token = newToken();

    config.invites = [
      ...config.invites.filter((item) => item.until > state.now()),
      { hash: hashKey(token), until: state.now() + INVITE_MS },
    ];
    await save(state);

    return { code: inviteCode(config.self, token) };
  });

const setGroup = async (state: LinkState, current: LinkConfig, group: Group) => {
  current.group = group;
  await save(state);
  await state.options.setInstances(others(group, current.self));
};

const LEADER_AWAY =
  'Only the leading instance changes the group, and it isn’t answering. Try again once it’s back.';

const ChangeSchema = z.discriminatedUnion('change', [
  z.object({ change: z.literal('add'), member: z.unknown() }),
  z.object({ change: z.literal('remove'), url: z.string() }),
  z.object({ change: z.literal('lead'), url: z.string() }),
]);

type Change = z.infer<typeof ChangeSchema>;

export const parseChange = (input: unknown) =>
  parseRequest(ChangeSchema, input, 'Send a change to the group.');

const askLeader = async (state: LinkState, current: LinkConfig, change: Change) => {
  const answer = await call(state, current.group.master, LINK_MEMBERSHIP_PATH, change).catch(
    (error: unknown) => {
      throw error instanceof RequestError && error.code === 'unavailable'
        ? new RequestError('unavailable', LEADER_AWAY)
        : error;
    },
  );

  await adopt(state, current, { group: parseExchange(answer).group, shared: {} });

  if (state.config) await save(state);
};

const added = (
  group: Group,
  { host, ...joining }: NonNullable<ReturnType<typeof parseJoining>>,
) => {
  const registered = freeHost(group, joining.url, host);

  return {
    ...group,
    members: [
      ...group.members.filter((item) => item.url !== joining.url),
      { ...joining, ...(registered ? { host: registered } : {}) },
    ],
    version: group.version + 1,
  };
};

// The removed one hears it straight away, so it stops calling. Whatever it answers is ignored:
// nothing is taken from an instance on its way out. Its authority left the group with it, so it's
// pinned for this one last call.
const tellRemoved = (state: LinkState, current: LinkConfig, removed: Member) =>
  call(
    state,
    removed.url,
    LINK_SYNC_PATH,
    { version: LINK_VERSION, group: current.group.signed },
    { pin: removed.ca },
  ).then(
    () => undefined,
    (error: unknown) => {
      logger.debug('The removed link member could not be notified: {error}', { error });
    },
  );

const NOT_LEADER = 'Choose another instance to lead before removing this one.';

const lead = async (state: LinkState, current: LinkConfig, change: Change, asker?: string) => {
  const { group } = current;

  if (change.change === 'add') {
    const joining = parseJoining(change.member);

    if (!joining || joining.url === current.self) {
      throw new RequestError('invalid-request', 'Send the joining instance’s address.');
    }

    return setGroup(state, current, sealGroup(current.signing, added(group, joining)));
  }

  const target = group.members.find((item) => item.url === change.url);

  if (!target) {
    throw new RequestError('invalid-request', 'Choose one of the linked instances.');
  }

  if (change.change === 'lead') {
    if (target.url !== current.self) {
      await setGroup(state, current, handOff(current.signing, group, target));
    }

    return;
  }

  if (target.url === current.self) throw new RequestError('invalid-request', NOT_LEADER);

  await setGroup(
    state,
    current,
    sealGroup(current.signing, {
      ...group,
      members: group.members.filter((item) => item.url !== target.url),
      version: group.version + 1,
    }),
  );

  if (target.url !== asker) await tellRemoved(state, current, target);
};

const fromMember = <T>(
  state: LinkState,
  caller: LinkCaller,
  take: (current: LinkConfig) => Promise<T>,
) =>
  state.serial(async () => {
    const current = state.config;

    return current && stillMember(state, caller) ? take(current) : undefined;
  });

const change = (state: LinkState, caller: LinkCaller, asked: Change) =>
  fromMember(state, caller, async (current) => {
    if (!leads(current)) {
      throw new RequestError('invalid-request', 'This instance doesn’t lead the group.');
    }

    await notice(state, current);
    await lead(state, current, asked, caller.url);

    return exchangeBody(current);
  });

const changeGroup = async (state: LinkState, asked: Change) => {
  const current = linked(state);

  await notice(state, current);

  if (leads(current)) await lead(state, current, asked);
  else await askLeader(state, current, asked);

  return current;
};

const AcceptSchema = z
  .object({ token: z.string().optional().catch(undefined), member: z.unknown() })
  .catch({ member: undefined });

const accept = (state: LinkState, input: unknown) =>
  state.serial(async () => {
    const current = state.config;
    const { token, member } = AcceptSchema.parse(input);
    const joining = parseJoining(member);

    if (current && (!joining || joining.url === current.self)) {
      throw new RequestError('invalid-request', 'Send the joining instance’s address.');
    }

    if (!current || !joining || !takeInvite(current, token, state.now())) {
      await save(state);

      return undefined;
    }

    await save(state);
    await changeGroup(state, { change: 'add', member: joining });

    return exchangeBody(current);
  });

const join = (
  state: LinkState,
  code: string | undefined,
  address: string | undefined,
  pin?: string,
) =>
  state.serial(async () => {
    if (state.config) {
      throw new RequestError('invalid-request', 'Leave the current group first.');
    }

    const self = httpsAddress(address, 'Open this instance at its HTTPS address to link it.');
    const { url, token } = parseInviteCode(code);
    const signing = newSigningKeys();

    const { holding: _holding, ...said } = await describe(state, self);
    const member = { url: self, key: signing.publicKey, ...said };

    const remote = await call(
      state,
      url,
      LINK_ACCEPT_PATH,
      { token, member },
      { signed: false, pin },
    ).then(parseExchange);

    if (
      !signedByItsLeader(remote.group) ||
      !remote.group.members.some((item) => item.url === self && item.key === signing.publicKey)
    ) {
      throw new RequestError('unavailable', 'The group it sent didn’t check out.');
    }

    const set = Object.fromEntries(
      Object.entries(remote.shared).filter(([, entry]) => entry?.value !== null),
    );

    state.config = {
      self,
      signing,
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

const pin = (state: LinkState, ca: string) =>
  state.serial(async () => {
    const current = linked(state);

    current.cas = [...new Set([...(current.cas ?? []), ca])].slice(-MAX_PINNED);
    await save(state);
  });

const receive = (state: LinkState, caller: LinkCaller, remote: Exchange) =>
  fromMember(state, caller, async (current) => {
    await notice(state, current);

    if (remote.member) describeMember(state, current, caller.url, remote.member);

    await adopt(state, current, remote);

    if (state.config) await save(state);

    return state.config ? exchangeBody(state.config) : undefined;
  });

const member = (state: LinkState, url: string | undefined) => {
  const found = linked(state).group.members.find((item) => item.url === url);

  if (!found) {
    throw new RequestError('invalid-request', 'Choose one of the linked instances.');
  }

  return found;
};

const setMaster = async (state: LinkState, url: string | undefined) => {
  await state.serial(async () => {
    const next = member(state, url).url;
    const current = await changeGroup(state, { change: 'lead', url: next });

    if (next !== current.self) {
      await trade(state, current, next).catch((error: unknown) => {
        logger.debug('The new link leader could not be notified: {error}', { error });
      });
    }
  });
  await state.changed();

  return view(state);
};

const remove = async (state: LinkState, url: string | undefined) => {
  await state.serial(async () => {
    const removed = member(state, url).url;
    const current = linked(state);

    if (removed === current.group.master) {
      if (current.group.members.length > 1) {
        throw new RequestError('invalid-request', NOT_LEADER);
      }

      await unlink(state);

      return;
    }

    if (removed === current.self) {
      await askLeader(state, current, { change: 'remove', url: removed }).catch(
        (error: unknown) => {
          logger.debug('The link leader could not be told this instance left: {error}', { error });
        },
      );

      if (state.config) await unlink(state);
    } else await changeGroup(state, { change: 'remove', url: removed });
  });
  await state.changed();

  return view(state);
};

const landing = (next: string | undefined) => (next && isSafeNext(next) ? next : undefined);

const signIn = async (state: LinkState, url: string | undefined, next?: string) => {
  const target = member(state, url);
  const { self } = linked(state);

  if (target.url === self) {
    throw new RequestError('invalid-request', 'Choose one of the other linked instances.');
  }

  const value = LinkClaimSchema.safeParse(await call(state, target.url, LINK_CLAIM_PATH, {}));

  if (!value.success) {
    throw new RequestError('unavailable', `${target.name} didn't sign you in.`);
  }

  const page = landing(next);

  return { url: `${target.url}${linkedSignInPage(value.data.claim, page)}`, from: self };
};

export type PeerPath = VmPath | typeof LINK_CHATS_PATH | typeof LINK_REPORT_PATH;

const VM_CALL_MS = 2 * 60_000;

const USAGE_BODY_BYTES = 8 * 1024 * 1024;

const isBrief = (path: PeerPath) => path === LINK_CHATS_PATH || path === LINK_REPOSITORY_PATH;

const briefly = (path: PeerPath) => (isBrief(path) ? { timeoutMs: BRIEF_CALL_MS } : undefined);

const waitForVm = ({ path, vm }: FromVmRequest) => {
  if (isBrief(path)) return BRIEF_CALL_MS;

  return vm ? VM_CALL_MS : PEER_CALL_MS;
};

const DESK_MS = 10_000;

const askDesks = async (state: LinkState) => {
  const current = state.config;

  if (!current) return [];

  const answers = await Promise.all(
    others(current.group, current.self).map(async (instance) => {
      const answer = await call(
        state,
        instance.url,
        PUSH_DESK_PATH,
        {},
        { timeoutMs: BRIEF_CALL_MS },
      ).catch(() => undefined);

      const desk = PushDeskSchema.safeParse(answer).data;

      return desk ? [{ instance: instance.name, ...desk }] : [];
    }),
  );

  return answers.flat();
};

const cachedDesks = (state: LinkState) => {
  const asked = createPromiseCache<string, { instance: string; active: boolean; visor: boolean }[]>(
    {
      ttlMs: DESK_MS,
      now: state.now,
      cacheErrors: true,
    },
  );

  return () => asked.read(JSON.stringify(state.config?.group), () => askDesks(state));
};

const tellDesktops = async (state: LinkState, notice: ShownNotice, except?: string) => {
  const current = state.config;

  if (!current) return [];

  const self = current.group.members.find((member) => member.url === current.self);
  const instance = notice.instance ?? (self && { url: self.url, name: self.name });

  const told = await Promise.all(
    others(current.group, current.self)
      .filter((member) => member.url !== except)
      .map(async (member) => {
        const answer = await call(
          state,
          member.url,
          PUSH_DESKTOP_PATH,
          { ...notice, ...(instance ? { instance } : {}) },
          { timeoutMs: BRIEF_CALL_MS },
        ).catch((error: unknown) => {
          logger.warning('{instance} could not show a notice on its desktop app: {error}', {
            instance: member.name,
            error,
          });
        });

        return PushDesktopAnswerSchema.safeParse(answer).data?.told ? [member.name] : [];
      }),
  );

  return told.flat();
};

const clearElsewhere = async (state: LinkState, cleared: PushCleared, except?: string) => {
  const current = state.config;

  if (!current) return;

  const to = leads(current)
    ? others(current.group, current.self).map((member) => member.url)
    : [current.group.master];

  await Promise.all(
    to
      .filter((url) => url !== except)
      .map((url) =>
        call(state, url, PUSH_CLEARED_PATH, cleared, { timeoutMs: BRIEF_CALL_MS }).catch(
          (error: unknown) => {
            logger.warning('A cleared notice could not reach {url}: {error}', { url, error });
          },
        ),
      ),
  );
};

const forwardNotice = async (state: LinkState, notice: RelayedNotice) => {
  const current = state.config;

  if (!current || leads(current)) return;

  await call(state, current.group.master, PUSH_RELAY_PATH, notice).catch((error: unknown) => {
    logger.warning('A notification could not be forwarded to the leading instance: {error}', {
      error,
    });
  });
};

const peerCalls = (state: LinkState) => ({
  ask: (url: string, path: PeerPath, body: unknown) =>
    call(state, member(state, url).url, path, body, briefly(path)),
  askVm: (url: string, body: VmRequest) =>
    call(
      state,
      member(state, url).url,
      LINK_VM_PATH,
      body,
      briefly(body.path) ?? { timeoutMs: VM_CALL_MS },
    ),
  askFromVm: (url: string, body: FromVmRequest) => {
    const { url: address, name } = member(state, url);

    return call(state, address, LINK_FROM_VM_PATH, body, { timeoutMs: waitForVm(body), name });
  },
  fetchFromVmBundle: (url: string, body: FromVmBundleRequest, dest: string) => {
    const { url: address, name } = member(state, url);

    return callForBundle(state, address, LINK_FROM_VM_BUNDLE_PATH, body, dest, name);
  },
  askTodo: (url: string, body: LinkedTodoRequest, timeoutMs?: number) =>
    call(state, member(state, url).url, LINK_TODO_PATH, body, timeoutMs ? { timeoutMs } : {}),
  askUsage: (url: string, body: LinkedUsageRequest) =>
    call(state, member(state, url).url, LINK_USAGE_PATH, body, { limit: USAGE_BODY_BYTES }),
  tradeDismissals: (url: string, body: object) =>
    call(state, member(state, url).url, LINK_DISMISSALS_PATH, body, {
      limit: RECORDS_BODY_BYTES,
      timeoutMs: BRIEF_CALL_MS,
    }),
  fetchRunBundle: (url: string, body: LinkedRunBundleRequest, dest: string) =>
    callForBundle(state, member(state, url).url, LINK_RUN_BUNDLE_PATH, body, dest),
  fetchVmBundle: (url: string, body: VmBundleRequest, dest: string) =>
    callForBundle(state, member(state, url).url, LINK_VM_BUNDLE_PATH, body, dest),
});

const membership = (state: LinkState) => ({
  invite: ({ origin }: { origin?: string }) => invite(state, origin),
  accept: (input: unknown) => accept(state, input),
  join: ({ code, origin }: { code?: string; origin?: string }) => join(state, code, origin),
  joinPinned: (code: string, origin: string, ca: string) => join(state, code, origin, ca),
  pin: (ca: string) => pin(state, ca),
  askCertificate: (holder: string, body: unknown) =>
    call(state, member(state, holder).url, LINK_CERTIFICATE_PATH, body),
  receive: (caller: LinkCaller, remote: Exchange) => receive(state, caller, remote),
  change: (caller: LinkCaller, asked: Change) => change(state, caller, asked),
  setMaster: ({ url }: { url?: string }) => setMaster(state, url),
  remove: ({ url }: { url?: string }) => remove(state, url),
});

const peerIdentity = (state: LinkState) => ({
  forward: () => {
    const { config } = state;

    return config && !leads(config) ? config.group.master : undefined;
  },
  peerTls: (url: string) => pinnedTls(state, url),
  peerFetch: (url: string, init: BunFetchRequestInit) =>
    (state.options.fetch ?? fetch)(url, { ...init, ...pinnedTls(state, url) }),
  groupAuthority: () => (state.config ? groupAuthority(state.config.group) : undefined),
  claimed: (headers: Headers) => claimed(state, headers),
  verified: (received: ReceivedCall): LinkCaller | undefined => {
    const found = verifiedCaller(state, received);

    return found ? { ...publicMember(found), key: found.key } : undefined;
  },
  current: (caller: Pick<LinkCaller, 'url' | 'key'>) => stillMember(state, caller),
  memberHost: (url: string) => state.config?.group.members.find((item) => item.url === url)?.host,
  peers: () => peersOf(state),
  peer: (url: string) => otherInstance(state, url),
  other: (name: string) => {
    const handle = instanceHandle(name.replace(/^@/, ''));

    return peersOf(state).find((item) => item.url === name || instanceHandle(item.name) === handle);
  },
});

const connect = (options: LinkOptions) => {
  const state: LinkState = {
    options,
    now: options.now ?? Date.now,
    nonces: createNonces(options.now ?? Date.now),
    rejected: new Map(),
    vms: new Map(),
    serial: createSerial(),
    changed: () => {
      lines.prune();
      leader.follow();

      return inStep.changed();
    },
  };

  const lines = createFollowerLines(state);

  const { closeNow, isAway, answers, heardFrom, look, ...now } = createLinkedNow(state, {
    back: (url) => {
      leader.back(url);

      return inStep.retry(url);
    },
    answered: (url, answer) => {
      if (inStep.answered(url, answer)) leader.back(url);
    },
    say: lines.changed,
  });

  const leader = createLeaderLine(state, { answers, look, heardChange: now.heardChange });

  const inStep = createInStep(state, {
    isAway,
    answers,
    lined: lines.has,
    reached: heardFrom,
    sync: lines.sync,
  });

  return {
    state,
    inStep,
    lines,
    heardFrom,
    isAway,
    now,
    close: () => {
      leader.close();
      lines.close();
      inStep.close();
      closeNow();
    },
  };
};

export const createLinkService = (options: LinkOptions) => {
  const { state, inStep, lines, heardFrom, isAway, now, close } = connect(options);
  const backends = createLinkedBackends(state);
  const group = membership(state);

  return {
    start: async () => {
      state.config = parseLinkConfig(await options.row.read());

      void state.changed();
    },
    close,
    isAway,
    view: () => view(state),
    loadVms: options.loadVms,
    trade: inStep.changed,
    announce: inStep.announce,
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
    updateBackend: backends.update,
    peerStatus: backends.status,
    backendFor: backends.receive,
    ...group,
    openLine: (...opening: Parameters<typeof lines.open>) => {
      now.heardChange(opening[0].url);

      return lines.open(...opening);
    },
    reachesHere: (url: string) =>
      state.config !== undefined && (leads(state.config) || state.config.group.master === url),
    receive: async (caller: LinkCaller, remote: Exchange) => {
      const answer = await group.receive(caller, remote);

      if (answer) {
        heardFrom(caller.url);
        inStep.heard(caller.url);
      }

      return answer;
    },
    setSync: (choice: Partial<LinkSync>) => inStep.setSwitches(choice).then(() => view(state)),
    records: inStep.receive,
    heldReminders: inStep.held,
    askLeader: inStep.askLeader,
    claim: () => (options.issueClaim ? { claim: options.issueClaim() } : undefined),
    signIn: ({ url, next }: { url?: string; next?: string }) => signIn(state, url, next),
    ...now,
    nowFor: async (url: string) => {
      const [answer, digest] = await Promise.all([now.nowFor(url), inStep.digest()]);

      return { ...answer, ...(digest ? { digest } : {}) };
    },
    ...createLinkedFrameChats(state),
    linkedDesks: cachedDesks(state),
    tellDesktops: (notice: ShownNotice, except?: string) => tellDesktops(state, notice, except),
    clearElsewhere: (cleared: PushCleared, except?: string) =>
      clearElsewhere(state, cleared, except),
    forwardNotice: (notice: RelayedNotice) => forwardNotice(state, notice),
    self: () => state.config?.self,
    ...peerIdentity(state),
    ...peerCalls(state),
  };
};

export type LinkService = ReturnType<typeof createLinkService>;
