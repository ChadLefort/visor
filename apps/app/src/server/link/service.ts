import { getLogger } from '@logtape/logtape';
import type {
  ExtensionLinkedOperation,
  ExtensionLinkedRequest,
} from '@visor/shared/browser/browser-extension-linked';
import type { PaneOperation, PaneRequest } from '@visor/shared/browser/browser-pane-relay';
import { instanceHandle } from '@visor/shared/composer/mentions';
import type {
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_REPORT_PATH,
  LinkSync,
  LinkView,
} from '@visor/shared/link/link';
import {
  isSafeNext,
  LINK_ACCEPT_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CLAIM_PATH,
  LINK_DISMISSALS_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_NOW_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_RUN_PATH,
  LINK_SYNC_PATH,
  LINK_TODO_PATH,
  LINK_VERSION,
  LinkClaimSchema,
  LinkedItemsSchema,
  linkedSignInPage,
} from '@visor/shared/link/link';
import { SharedNeedsSchema } from '@visor/shared/link/linked-needs';
import type { LinkedNeedsNow } from '@visor/shared/link/linked-needs';
import type {
  LinkedRunBundleRequest,
  LinkedRunExecRequest,
  LinkedRunRequest,
} from '@visor/shared/link/linked-runs';
import type { LinkedTodoRequest } from '@visor/shared/link/linked-todos';
import {
  PUSH_CLEARED_PATH,
  PUSH_DESK_PATH,
  PUSH_DESKTOP_PATH,
  PushDeskSchema,
  PushDesktopAnswerSchema,
} from '@visor/shared/notifications/push';
import type { PushCleared, ShownNotice } from '@visor/shared/notifications/push';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { hashKey } from '~/server/auth/key-hash';
import { createAwayWatch } from '~/server/cache/away';
import { createPromiseCache } from '~/server/cache/promises';
import { createSerial } from '~/server/runtime/serialize';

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
import { paneRequest } from './pane';
import { BRIEF_CALL_MS } from './peer-call';
import { createRecordSync, linkSync, RECORDS_BODY_BYTES } from './records';
import { createNonces, newSigningKeys, signedHeaders } from './signing';
import {
  adopt,
  call,
  callToFile,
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
  tick,
  trade,
  unlink,
  verifiedCaller,
} from './trade';
import type { LinkOptions, LinkState, ReceivedCall } from './trade';

const logger = getLogger(['visor', 'link', 'service']);

const INVITE_MS = 10 * 60_000;

const linked = (state: LinkState) => {
  if (!state.config) {
    throw new WorkflowControlError('invalid-request', 'This instance isn’t linked yet.');
  }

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

const askLeader = async (state: LinkState, current: LinkConfig, change: Change) => {
  const answer = await call(state, current.group.master, LINK_MEMBERSHIP_PATH, change).catch(
    (error: unknown) => {
      throw error instanceof RequestError && error.code === 'unavailable'
        ? new WorkflowControlError('unavailable', LEADER_AWAY)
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
      throw new WorkflowControlError('invalid-request', 'Send the joining instance’s address.');
    }

    return setGroup(state, current, sealGroup(current.signing, added(group, joining)));
  }

  const target = group.members.find((item) => item.url === change.url);

  if (!target) {
    throw new WorkflowControlError('invalid-request', 'Choose one of the linked instances.');
  }

  if (change.change === 'lead') {
    if (target.url !== current.self) {
      await setGroup(state, current, handOff(current.signing, group, target));
    }

    return;
  }

  if (target.url === current.self) throw new WorkflowControlError('invalid-request', NOT_LEADER);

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

const changeAsked = (state: LinkState, caller: LinkCaller, input: unknown) =>
  fromMember(state, caller, async (current) => {
    if (!leads(current)) {
      throw new WorkflowControlError('invalid-request', 'This instance doesn’t lead the group.');
    }

    const asked = ChangeSchema.safeParse(input);

    if (!asked.success) {
      throw new WorkflowControlError('invalid-request', 'Send a change to the group.');
    }

    await notice(state, current);
    await lead(state, current, asked.data, caller.url);

    return exchangeBody(current);
  });

const change = async (state: LinkState, caller: LinkCaller, input: unknown) => {
  const answer = await changeAsked(state, caller, input);

  void tick(state).catch((error: unknown) => {
    logger.warning('The linked group could not be told of a change: {error}', { error });
  });

  return answer;
};

const changeGroup = async (state: LinkState, asked: Change) => {
  const current = linked(state);

  await notice(state, current);

  if (leads(current)) await lead(state, current, asked);
  else await askLeader(state, current, asked);

  return current;
};

// Anything missing or malformed reads as not sent, so a bad invite answers as a used-up one.
const AcceptSchema = z
  .object({ token: z.string().optional().catch(undefined), member: z.unknown() })
  .catch({ member: undefined });

const accept = (state: LinkState, input: unknown) =>
  state.serial(async () => {
    const current = state.config;
    const { token, member } = AcceptSchema.parse(input);
    const joining = parseJoining(member);

    // Checked first, so a bad address doesn't use up the invite.
    if (current && (!joining || joining.url === current.self)) {
      throw new WorkflowControlError('invalid-request', 'Send the joining instance’s address.');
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
      throw new WorkflowControlError('invalid-request', 'Leave the current group first.');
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
      throw new WorkflowControlError('unavailable', 'The group it sent didn’t check out.');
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

const receive = (state: LinkState, caller: LinkCaller, input: unknown) =>
  fromMember(state, caller, async (current) => {
    const remote = parseExchange(input);

    await notice(state, current);

    if (remote.member) describeMember(state, current, caller.url, remote.member);

    await adopt(state, current, remote);

    if (state.config) await save(state);

    return state.config ? exchangeBody(state.config) : undefined;
  });

const member = (state: LinkState, url: string | undefined) => {
  const found = linked(state).group.members.find((item) => item.url === url);

  if (!found) {
    throw new WorkflowControlError('invalid-request', 'Choose one of the linked instances.');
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
  await tick(state);

  return view(state);
};

const remove = async (state: LinkState, url: string | undefined) => {
  await state.serial(async () => {
    const removed = member(state, url).url;
    const current = linked(state);

    if (removed === current.group.master) {
      if (current.group.members.length > 1) {
        throw new WorkflowControlError('invalid-request', NOT_LEADER);
      }

      await unlink(state);

      return;
    }

    // Leaving never waits on the leader: it's told, and this instance forgets the group either way.
    if (removed === current.self) {
      await askLeader(state, current, { change: 'remove', url: removed }).catch(
        (error: unknown) => {
          logger.debug('The link leader could not be told this instance left: {error}', { error });
        },
      );

      if (state.config) await unlink(state);
    } else await changeGroup(state, { change: 'remove', url: removed });
  });
  await tick(state);

  return view(state);
};

const landing = (next: string | undefined) => (next && isSafeNext(next) ? next : undefined);

const signIn = async (state: LinkState, url: string | undefined, next?: string) => {
  const target = member(state, url);
  const { self } = linked(state);

  if (target.url === self) {
    throw new WorkflowControlError('invalid-request', 'Choose one of the other linked instances.');
  }

  const value = LinkClaimSchema.safeParse(await call(state, target.url, LINK_CLAIM_PATH, {}));

  if (!value.success) {
    throw new WorkflowControlError('unavailable', `${target.name} didn't sign you in.`);
  }

  const page = landing(next);

  return { url: `${target.url}${linkedSignInPage(value.data.claim, page)}`, from: self };
};

const NOW_MS = 10_000;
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
        ...(now.data.commands === undefined ? {} : { commands: now.data.commands }),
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

const position = (state: LinkState, url: string) =>
  (state.config?.group.members.findIndex((member) => member.url === url) ?? -1) + 1;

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
      if (gone) {
        logger.info('Linked instance {position} is away: {reason}', {
          position: position(state, url),
          reason: away.reason(url),
        });
      } else logger.info('Linked instance {position} is back.', { position: position(state, url) });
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

const RUN_BUNDLE_BYTES = 512 * 1024 * 1024;
const RUN_BUNDLE_MS = 10 * 60_000;

type PeerChatPath = typeof LINK_CHAT_PATH | typeof LINK_CHATS_PATH | typeof LINK_REPORT_PATH;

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

// oxlint-disable-next-line visor/comments
// Each Mac's desktop app shows the whole group's notices, as the phone does, so the instance that
// leads hands each one on, naming where it came from.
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

// oxlint-disable-next-line visor/comments
// A cleared notice goes to the instance that leads, which tells every other one, so it closes on
// every Mac and phone once. Nothing goes back to where it came from.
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

const peerCalls = (state: LinkState) => ({
  ask: (url: string, path: PeerChatPath, body: unknown) =>
    call(state, member(state, url).url, path, body),
  askRun: (url: string, body: LinkedRunRequest) =>
    call(state, member(state, url).url, LINK_RUN_PATH, body),
  askRunExec: (url: string, body: LinkedRunExecRequest) =>
    call(state, member(state, url).url, LINK_RUN_EXEC_PATH, body),
  askTodo: (url: string, body: LinkedTodoRequest, timeoutMs?: number) =>
    call(state, member(state, url).url, LINK_TODO_PATH, body, timeoutMs ? { timeoutMs } : {}),
  tradeDismissals: (url: string, body: object) =>
    call(state, member(state, url).url, LINK_DISMISSALS_PATH, body, {
      limit: RECORDS_BODY_BYTES,
      timeoutMs: BRIEF_CALL_MS,
    }),
  askRepository: (url: string, body: { repository: string }) =>
    call(state, member(state, url).url, LINK_REPOSITORY_PATH, body, { timeoutMs: BRIEF_CALL_MS }),
  fetchRunBundle: (url: string, body: LinkedRunBundleRequest, dest: string) =>
    callToFile(state, member(state, url).url, LINK_RUN_BUNDLE_PATH, body, dest, {
      limit: RUN_BUNDLE_BYTES,
      timeoutMs: RUN_BUNDLE_MS,
    }),
});

const membership = (state: LinkState) => ({
  invite: ({ origin }: { origin?: string }) => invite(state, origin),
  accept: (input: unknown) => accept(state, input),
  join: ({ code, origin }: { code?: string; origin?: string }) => join(state, code, origin),
  joinPinned: (code: string, origin: string, ca: string) => join(state, code, origin, ca),
  pin: (ca: string) => pin(state, ca),
  askCertificate: (holder: string, body: unknown) =>
    call(state, member(state, holder).url, LINK_CERTIFICATE_PATH, body),
  receive: (caller: LinkCaller, input: unknown) => receive(state, caller, input),
  change: (caller: LinkCaller, input: unknown) => change(state, caller, input),
  setMaster: ({ url }: { url?: string }) => setMaster(state, url),
  remove: ({ url }: { url?: string }) => remove(state, url),
});

const peerIdentity = (state: LinkState) => ({
  forward: () => {
    const { config } = state;

    return config && !leads(config)
      ? {
          url: config.group.master,
          headers: (path: string, body: string) =>
            signedHeaders(
              config,
              { method: 'POST', origin: config.group.master, path, body },
              state.now(),
            ),
          ...pinnedTls(state, config.group.master),
        }
      : undefined;
  },
  peerTls: (url: string) => pinnedTls(state, url),
  groupAuthority: () => (state.config ? groupAuthority(state.config.group) : undefined),
  claimed: (headers: Headers) => claimed(state, headers),
  verified: (received: ReceivedCall): LinkCaller | undefined => {
    const found = verifiedCaller(state, received);

    return found ? { ...publicMember(found), key: found.key } : undefined;
  },
  current: (caller: Pick<LinkCaller, 'url' | 'key'>) => stillMember(state, caller),
  memberHost: (url: string) => state.config?.group.members.find((item) => item.url === url)?.host,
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

export const createLinkService = (options: LinkOptions) => {
  const state: LinkState = {
    options,
    now: options.now ?? Date.now,
    nonces: createNonces(options.now ?? Date.now),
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
      timer = setInterval(records.round as () => void, RECORD_ROUND_MS);
      timer.unref?.();
    },
    close: () => {
      clearInterval(timer);
      onNow.close();
    },
    view: () => view(state),
    trade: async () => {
      await state.round?.catch(() => undefined);
      await tick(state);
    },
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
    setSync: (choice: Partial<LinkSync>) => records.setSwitches(choice).then(() => view(state)),
    records: records.receive,
    heldReminders: records.held,
    claim: () => (options.issueClaim ? { claim: options.issueClaim() } : undefined),
    signIn: ({ url, next }: { url?: string; next?: string }) => signIn(state, url, next),
    nowFor: async () => (options.nowItems ? await options.nowItems() : undefined),
    ...createLinkedFrameChats(state),
    linkedNow: onNow.read,
    linkedDesks: cachedDesks(state),
    tellDesktops: (notice: ShownNotice, except?: string) => tellDesktops(state, notice, except),
    clearElsewhere: (cleared: PushCleared, except?: string) =>
      clearElsewhere(state, cleared, except),
    self: () => state.config?.self,
    ...peerIdentity(state),
    ...peerCalls(state),
  };
};

export type LinkService = ReturnType<typeof createLinkService>;
