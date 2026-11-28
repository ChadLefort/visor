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

/** A page of this app, like a chat: a short path with no host, so landing there can't leave it. */
export const isSafeNext = (next: string) => /^\/(?!\/)[\w/-]*$/.test(next) && next.length < 300;

/** An instance in the linked group, as it names itself. */
export const LinkMemberSchema = z.object({
  url: z.string(),
  name: z.string(),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
});

export type LinkMember = z.infer<typeof LinkMemberSchema>;

/** What the group keeps one copy of on every instance, besides its settings; each is off at first. */
export const LinkSyncSchema = z.object({ todos: z.boolean(), calendar: z.boolean() });

export type LinkSync = z.infer<typeof LinkSyncSchema>;

/** This instance's place in the group as Settings shows it; keys never leave the server. */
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

/** Sent with every trade, so an older instance can say it needs updating rather than misread one. */
export const LINK_VERSION = 2;

/** Where linked instances call each other, each call signed rather than carrying a session. */
export const LINK_ACCEPT_PATH = '/api/link/peer/accept';
export const LINK_SYNC_PATH = '/api/link/peer/sync';
/** A member asks the leader, which alone changes the group, to add, remove or hand on the lead. */
export const LINK_MEMBERSHIP_PATH = '/api/link/peer/membership';
export const LINK_CLAIM_PATH = '/api/link/peer/claim';
export const LINK_NOW_PATH = '/api/link/peer/now';
export const LINK_BACKEND_PATH = '/api/link/peer/backend';
/** An agent hands work to another instance as a chat there, which reports back when it's done. */
export const LINK_CHAT_PATH = '/api/link/peer/chat';
export const LINK_REPORT_PATH = '/api/link/peer/report';
/** Synced todos and calendar events, traded with the leader. */
export const LINK_RECORDS_PATH = '/api/link/peer/records';
/** How the chats a conversation started on another instance are getting on there. */
export const LINK_CHATS_PATH = '/api/link/peer/chats';
/** A chat's read-only view for another instance's wall frame, as the frame shows its own. */
export const LINK_FRAME_CHAT_PATH = '/api/link/peer/frame-chat';
/** A run of a split on another instance: started, looked at, told something or stopped there. */
export const LINK_RUN_PATH = '/api/link/peer/run';
/** A run's branch from the instance it ran on, as a Git bundle. */
export const LINK_RUN_BUNDLE_PATH = '/api/link/peer/run-bundle';
/** Whether an instance has a repository, or could clone it, to take a run in it. */
export const LINK_REPOSITORY_PATH = '/api/link/peer/repository';
/** A synced todo the owner pressed Start on elsewhere, started here, or how its work here stands. */
export const LINK_TODO_PATH = '/api/link/peer/todo';
/** Needs you rows the owner dismissed or restored on another instance, to hide or show here too. */
export const LINK_DISMISSALS_PATH = '/api/link/peer/dismissals';
/**
 * Linking with a matching code, before the two are linked: the steps carry no keys or secrets
 * until both owners confirm, so this one route takes no key and is rate limited instead.
 */
export const LINK_PAIR_PATH = '/api/link/peer/pair';
/** A linked instance asks the one holding the group's authority to issue its certificate. */
export const LINK_CERTIFICATE_PATH = '/api/link/peer/certificate';

/** What a linked instance sends to `LINK_FRAME_CHAT_PATH`: the chat there it wants. */
export const FrameChatAskSchema = z.object({
  key: z.string().check(z.minLength(1), z.maxLength(200)),
});

/** Opens an instance signed in, with a one-time claim another linked instance asked it for. */
export const LINKED_SIGN_IN_PATH = '/api/auth/linked';

/** A linked sign-in's claim: 32 random bytes in base64url. */
const LINKED_CLAIM = /^[\w-]{43}$/;

/** The page that signs in with a claim, landing on `next`, a page of this app, when there is one. */
export const linkedSignInPage = (claim: string, next?: string) =>
  `${LINKED_SIGN_IN_PATH}?claim=${encodeURIComponent(claim)}${next ? `&next=${encodeURIComponent(next)}` : ''}`;

/** Whether a page is a linked sign-in to a page of this app, written as `linkedSignInPage` writes it. */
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

/** A ticket or chat another linked instance has that needs the owner or is working. */
export const LinkedItemSchema = z.object({
  key: z.string(),
  summary: z.string(),
  status: TicketStatusSchema,
  kind: z.optional(z.literal('chat')),
  provider: z.optional(z.string()),
  unseenCompletion: z.optional(z.literal(true)),
  question: z.optional(z.string()),
  /** A chat it started on another linked instance that's waiting on the owner there. */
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

/** Each other linked instance with what it has on now, or why it couldn't say. */
export const LinkedNowSchema = z.array(
  z.object({
    instance: LinkMemberSchema,
    items: z.array(LinkedItemSchema),
    splits: z.optional(z.array(LinkedItemSchema)),
    error: z.optional(z.string()),
  }),
);

export type LinkedNow = z.infer<typeof LinkedNowSchema>;

/** Which linked instance a call comes from, when it was signed, its one-time nonce and signature. */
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
  /** Which Visor build answers, like `0.1.0 (abc123def)`; older instances leave it out. */
  build: z.optional(z.string().check(z.maxLength(200))),
  /** How it shares on the home network, in a few words; older instances leave it out. */
  sharing: z.optional(z.string().check(z.maxLength(300))),
});

export type BackendStatus = z.infer<typeof BackendStatusSchema>;

export const LinkedBackendSchema = z.object({
  url: z.string(),
  backend: z.optional(BackendStatusSchema),
});

export type LinkedBackend = z.infer<typeof LinkedBackendSchema>;

export const LinkedBackendsSchema = z.array(LinkedBackendSchema);

/** A one-time sign-in another linked instance hands over. */
export const LinkClaimSchema = z.object({ claim: z.string() });

/** Where to open another linked instance signed in. */
export const LinkSignInSchema = z.object({ url: z.string() });

// The owner's link actions read a field that isn't text as missing, which each action refuses with
// its own message.
const text = z.catch(z.optional(z.string()), undefined);

/** Inviting another instance, from this one's own address. */
export const LinkInviteSchema = z.object({ origin: text });

/** Joining a group with the code another instance showed. */
export const LinkJoinSchema = z.object({ code: text, origin: text });

/** Choosing a linked instance: to lead, to remove or to sign in to. */
export const LinkMemberChoiceSchema = z.object({ url: text, next: text });

/** Turning the group's todo or calendar sync on or off; one left out stays as it is. */
export const LinkSyncChoiceSchema = z.object({
  todos: z.optional(z.boolean()),
  calendar: z.optional(z.boolean()),
});

/** Restarting a linked instance's backend, as last checked. */
export const LinkRestartSchema = z.object({ url: text, bootId: text });

/** What a linked instance asks of another's backend. */
export const BackendActionSchema = z.object({
  action: z.enum(['status', 'restart']),
  bootId: text,
});

export const KeySchema = z.string().check(z.regex(/^[\w-]{1,200}$/));

/** A chat to start on another linked instance, and the conversation there it reports back to. */
export const LinkedChatRequestSchema = z.object({
  idempotencyKey: z.optional(z.string().check(z.minLength(1), z.maxLength(300))),
  prompt: z.string().check(z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
  model: z.optional(ModelChoiceSchema),
  /** The repository the asking conversation works in, by its origin remote, for a project here. */
  repository: z.optional(z.string().check(z.maxLength(300))),
  /** The limits the asking conversation works under, which the chat keeps. */
  guarded: z.optional(z.literal(true)),
  sandboxed: z.optional(z.literal(true)),
  origin: z.object({
    key: KeySchema,
    summary: z.string().check(z.maxLength(300)),
    /** Its page on the asking instance, for the chat to link back to. */
    path: z.string().check(z.refine(isSafeNext)),
  }),
  /** A chat the same conversation started there before, to carry on instead of starting one. */
  continue: z.optional(KeySchema),
});

export type LinkedChatRequest = z.infer<typeof LinkedChatRequestSchema>;

/** The chat a linked instance started. */
export const LinkedChatSchema = z.object({ key: KeySchema, summary: z.string() });

export type LinkedChat = z.infer<typeof LinkedChatSchema>;

/** A chat's answer, for the conversation on the instance that asked for it. */
export const LinkedReportSchema = z.object({
  origin: KeySchema,
  chat: LinkedChatSchema,
  /** What the chat said and whether it needs the owner, so each is reported once. */
  state: z.string().check(z.minLength(1), z.maxLength(200)),
  report: z.string().check(z.maxLength(MAX_MESSAGE_LENGTH)),
  /** What it's waiting on the owner for there, if anything. */
  waiting: z.optional(LinkedWaitingSchema),
  /** It's gone there, so nothing waits on the owner for it any more; there's nothing to read. */
  removed: z.optional(z.literal(true)),
});

export type LinkedReport = z.infer<typeof LinkedReportSchema>;

/** The chats one conversation started on another instance, to ask how each is getting on. */
export const LinkedChatsRequestSchema = z.object({
  origin: KeySchema,
  keys: z.array(KeySchema).check(z.maxLength(100)),
});

/** A chat as the conversation that started it lists it; a deleted one isn't there. */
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

/** Linking with a matching code, as both owners see it in any open Visor tab. */
export type PairingSide = {
  id: string;
  name: string;
  url: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  /** The six digits to type on the other Visor; only the side that started the link shows them. */
  code?: string;
  state: 'confirm' | 'waiting' | 'linked' | 'failed';
  error?: string;
};

export type PairingView = {
  /** One this instance started, from Nearby. */
  outgoing?: PairingSide;
  /** Those other instances started with this one, each waiting for the digits it shows. */
  incoming: PairingSide[];
};

/** A Visor found nearby: its id, authority's SHA-256 and address, as its Nearby row has them. */
export const PairingStartSchema = z.strictObject({
  id: z.string().check(z.regex(/^[0-9a-f]{16}$/)),
  ca: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
  url: z.string().check(z.maxLength(2048)),
  local: z.optional(z.string().check(z.maxLength(2048))),
});

/** The six digits another Visor shows, typed here. */
export const PairingCodeSchema = z.strictObject({ code: z.string().check(z.regex(/^\d{6}$/)) });

export const PairingIdSchema = z.string().check(z.regex(/^[0-9a-f]{32}$/));

export const PairingChoiceSchema = z.strictObject({ id: PairingIdSchema });
