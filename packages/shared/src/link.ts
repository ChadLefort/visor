import * as z from 'zod/mini';

import {
  type InstanceColor,
  InstanceColorSchema,
  type InstanceIcon,
  InstanceIconSchema,
} from './instances';
import { MAX_MESSAGE_LENGTH } from './messages';
import {
  CHAT_ORIGINS,
  LinkedWaitingSchema,
  ModelChoiceSchema,
  RemoteWaitingSchema,
  RunRowSchema,
  TicketStatusSchema,
} from './types';
import { isDateString } from './wire';

export const isSafeNext = (next: string) => /^\/(?!\/)[\w/-]*$/.test(next) && next.length < 300;

export const LinkMemberSchema = z.object({
  url: z.string(),
  name: z.string(),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
});

export type LinkMember = z.infer<typeof LinkMemberSchema>;

export const LinkSyncSchema = z.object({ todos: z.boolean(), calendar: z.boolean() });

export type LinkSync = z.infer<typeof LinkSyncSchema>;

export const LinkViewSchema = z.discriminatedUnion('linked', [
  z.object({
    linked: z.literal(false),
    /** Its group ended with an update to how instances link, so it has to be linked again. */
    relink: z.optional(z.literal(true)),
  }),
  z.object({
    linked: z.literal(true),
    self: z.string(),
    master: z.string(),
    members: z.array(LinkMemberSchema),
    sync: LinkSyncSchema,
  }),
]);

export type LinkView = z.infer<typeof LinkViewSchema>;

export const LINK_VERSION = 3;

/** Where linked instances call each other, each call signed rather than carrying a session. */
export const LINK_ACCEPT_PATH = '/api/link/peer/accept';
export const LINK_SYNC_PATH = '/api/link/peer/sync';
export const LINK_MEMBERSHIP_PATH = '/api/link/peer/membership';
export const LINK_CLAIM_PATH = '/api/link/peer/claim';
export const LINK_NOW_PATH = '/api/link/peer/now';
export const LINK_BACKEND_PATH = '/api/link/peer/backend';
export const LINK_CHAT_PATH = '/api/link/peer/chat';
export const LINK_REPORT_PATH = '/api/link/peer/report';
export const LINK_RECORDS_PATH = '/api/link/peer/records';
export const LINK_CHATS_PATH = '/api/link/peer/chats';
export const LINK_FRAME_CHAT_PATH = '/api/link/peer/frame-chat';
export const LINK_RUN_PATH = '/api/link/peer/run';
export const LINK_RUN_BUNDLE_PATH = '/api/link/peer/run-bundle';
export const LINK_REPOSITORY_PATH = '/api/link/peer/repository';
export const LINK_TODO_PATH = '/api/link/peer/todo';
export const LINK_DISMISSALS_PATH = '/api/link/peer/dismissals';
/**
 * Linking with a matching code, before the two are linked: the steps carry no keys or secrets
 * until the owner approves, so this one route takes no key and is rate limited instead.
 */
export const LINK_PAIR_PATH = '/api/link/peer/pair';
export const LINK_CERTIFICATE_PATH = '/api/link/peer/certificate';

export const FrameChatAskSchema = z.object({
  key: z.string().check(z.minLength(1), z.maxLength(200)),
});

export const LINKED_SIGN_IN_PATH = '/api/auth/linked';

/** A linked sign-in's claim: 32 random bytes in base64url. */
const LINKED_CLAIM = /^[\w-]{43}$/;

export const linkedSignInPage = (claim: string, next?: string) =>
  `${LINKED_SIGN_IN_PATH}?claim=${encodeURIComponent(claim)}${next ? `&next=${encodeURIComponent(next)}` : ''}`;

export const isLinkedSignInPage = (page: string) => {
  const query = page.startsWith(`${LINKED_SIGN_IN_PATH}?`)
    ? new URLSearchParams(page.slice(LINKED_SIGN_IN_PATH.length + 1))
    : undefined;

  const claim = query?.get('claim') ?? '';
  const next = query?.get('next') ?? undefined;

  return (
    LINKED_CLAIM.test(claim) &&
    (next === undefined || isSafeNext(next)) &&
    page === linkedSignInPage(claim, next)
  );
};

export const LinkedItemSchema = z.object({
  key: z.string(),
  summary: z.string(),
  status: TicketStatusSchema,
  kind: z.optional(z.literal('chat')),
  provider: z.optional(z.string()),
  unseenCompletion: z.optional(z.literal(true)),
  question: z.optional(z.string()),
  remoteWaiting: z.optional(RemoteWaitingSchema),
  snoozedUntil: z.optional(z.string().check(z.refine(isDateString))),
  /**
   * A chat outside every project and sandbox, whose conversation another instance's wall frame may
   * show read only. Older instances leave it out, and their chats don't open there.
   */
  readable: z.optional(z.literal(true)),
  /**
   * What started the chat when the owner didn't. Older instances leave it out, and an origin this
   * one doesn't know reads as missing rather than losing the instance's whole list.
   */
  origin: z.catch(z.optional(z.enum(CHAT_ORIGINS)), undefined),
  /** Its latest answer reached the owner where they asked; older instances leave it out. */
  repliedThere: z.optional(z.literal(true)),
  /**
   * Its runs, each with the instance it lives on, that one included, and its page there. Older
   * instances leave it out, and a list this one can't read folds nothing rather than losing the rest.
   */
  runs: z.catch(z.optional(z.array(RunRowSchema)), undefined),
  updatedAt: z.string(),
});

export type LinkedItem = z.infer<typeof LinkedItemSchema>;

/**
 * What an instance has on now, and its idle orchestrators with runs on other instances, which fold
 * those runs under them there as they do here. Older instances leave splits out, and a list this
 * instance can't read folds nothing rather than dropping the rest.
 */
export const LinkedItemsSchema = z.object({
  items: z.array(LinkedItemSchema),
  splits: z.catch(z.optional(z.array(LinkedItemSchema)), undefined),
});

export type LinkedItems = z.infer<typeof LinkedItemsSchema>;

export const LinkedNowSchema = z.array(
  z.object({
    instance: LinkMemberSchema,
    items: z.array(LinkedItemSchema),
    splits: z.optional(z.array(LinkedItemSchema)),
    error: z.optional(z.string()),
  }),
);

export type LinkedNow = z.infer<typeof LinkedNowSchema>;

export const LINK_INSTANCE_HEADER = 'x-visor-instance';
export const LINK_TIMESTAMP_HEADER = 'x-visor-timestamp';
export const LINK_NONCE_HEADER = 'x-visor-nonce';
export const LINK_SIGNATURE_HEADER = 'x-visor-signature';

export const LINK_SIGNED_HEADERS = [
  LINK_INSTANCE_HEADER,
  LINK_TIMESTAMP_HEADER,
  LINK_NONCE_HEADER,
  LINK_SIGNATURE_HEADER,
];

export const BackendStatusSchema = z.object({
  bootId: z.string(),
  available: z.boolean(),
  restarting: z.boolean(),
  error: z.optional(z.string()),
  build: z.optional(z.string().check(z.maxLength(200))),
  sharing: z.optional(z.string().check(z.maxLength(300))),
});

export type BackendStatus = z.infer<typeof BackendStatusSchema>;

export const LinkedBackendSchema = z.object({
  url: z.string(),
  backend: z.optional(BackendStatusSchema),
});

export type LinkedBackend = z.infer<typeof LinkedBackendSchema>;

export const LinkedBackendsSchema = z.array(LinkedBackendSchema);

export const LinkClaimSchema = z.object({ claim: z.string() });

/**
 * Where to open another linked instance signed in, and the address the group knows the asking one
 * by, the only one another instance lets frame it.
 */
export const LinkSignInSchema = z.object({ url: z.string(), from: z.string() });

// The owner's link actions read a field that isn't text as missing, which each action refuses with
// its own message.
const text = z.catch(z.optional(z.string()), undefined);

export const LinkInviteSchema = z.object({ origin: text });

export const LinkJoinSchema = z.object({ code: text, origin: text });

export const LinkMemberChoiceSchema = z.object({ url: text, next: text });

export const LinkSyncChoiceSchema = z.object({
  todos: z.optional(z.boolean()),
  calendar: z.optional(z.boolean()),
});

export const LinkRestartSchema = z.object({ url: text, bootId: text });

export const BackendActionSchema = z.object({
  action: z.enum(['status', 'restart']),
  bootId: text,
});

export const KeySchema = z.string().check(z.regex(/^[\w-]{1,200}$/));

export const LinkedChatRequestSchema = z.object({
  idempotencyKey: z.optional(z.string().check(z.minLength(1), z.maxLength(300))),
  prompt: z.string().check(z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
  model: z.optional(ModelChoiceSchema),
  /** The repository the asking conversation works in, by its origin remote, for a project here. */
  repository: z.optional(z.string().check(z.maxLength(300))),
  guarded: z.optional(z.literal(true)),
  sandboxed: z.optional(z.literal(true)),
  origin: z.object({
    key: KeySchema,
    summary: z.string().check(z.maxLength(300)),
    path: z.string().check(z.refine(isSafeNext)),
  }),
  continue: z.optional(KeySchema),
});

export type LinkedChatRequest = z.infer<typeof LinkedChatRequestSchema>;

export const LinkedChatSchema = z.object({ key: KeySchema, summary: z.string() });

export type LinkedChat = z.infer<typeof LinkedChatSchema>;

export const LinkedReportSchema = z.object({
  origin: KeySchema,
  chat: LinkedChatSchema,
  /** What the chat said and whether it needs the owner, so each is reported once. */
  state: z.string().check(z.minLength(1), z.maxLength(200)),
  report: z.string().check(z.maxLength(MAX_MESSAGE_LENGTH)),
  waiting: z.optional(LinkedWaitingSchema),
  /** It's gone there, so nothing waits on the owner for it any more; there's nothing to read. */
  removed: z.optional(z.literal(true)),
});

export type LinkedReport = z.infer<typeof LinkedReportSchema>;

export const LinkedChatsRequestSchema = z.object({
  origin: KeySchema,
  keys: z.array(KeySchema).check(z.maxLength(100)),
});

export const LinkedChatStateSchema = z.object({
  key: KeySchema,
  summary: z.string(),
  status: TicketStatusSchema,
  /** As `provider/model`. */
  model: z.optional(z.string()),
  archived: z.optional(z.literal(true)),
  updatedAt: z.string(),
});

export type LinkedChatState = z.infer<typeof LinkedChatStateSchema>;

export const LinkedChatStatesSchema = z.object({ chats: z.array(LinkedChatStateSchema) });

/**
 * A chat this conversation started on another instance, numbered per instance in the order they
 * started, with how it's getting on there, or no `state` while that instance can't be reached.
 */
export const RemoteChatSchema = z.object({
  instance: z.object({ url: z.string(), name: z.string() }),
  key: KeySchema,
  summary: z.string(),
  number: z.number(),
  state: z.optional(z.omit(LinkedChatStateSchema, { key: true, summary: true })),
});

export type RemoteChat = z.infer<typeof RemoteChatSchema>;

export const RemoteChatsSchema = z.array(RemoteChatSchema);

export type PairingSide = {
  id: string;
  name: string;
  url: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  code?: string;
  state: 'confirm' | 'waiting' | 'linked' | 'failed';
  error?: string;
};

export type PairingView = {
  outgoing?: PairingSide;
  incoming: PairingSide[];
};

export const PairingStartSchema = z.strictObject({
  id: z.string().check(z.regex(/^[0-9a-f]{16}$/)),
  ca: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
  url: z.string().check(z.maxLength(2048)),
  local: z.optional(z.string().check(z.maxLength(2048))),
});

export const PairingIdSchema = z.string().check(z.regex(/^[0-9a-f]{32}$/));

export const PairingChoiceSchema = z.strictObject({ id: PairingIdSchema });
