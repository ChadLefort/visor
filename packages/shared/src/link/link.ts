import * as z from 'zod/mini';

import { RELEASE_VERSION } from '../build/build-version';
import { LINUX_PACKAGES } from '../build/desktop-runtime';
import { MAX_MESSAGE_LENGTH } from '../chats/messages';
import {
  CHAT_ORIGINS,
  LinkedWaitingSchema,
  RemoteWaitingSchema,
  RunRowSchema,
  TicketStatusSchema,
} from '../chats/ticket';
import { ModelChoiceSchema } from '../models/model-options';
import { isAppPage } from '../navigation/app-page';
import { LinkedActivitySchema } from '../notifications/push';
import { isDateString } from '../wire';
import { InstanceColorSchema, InstanceIconSchema } from './instances';
import type { InstanceColor, InstanceIcon } from './instances';

export const isSafeNext = (next: string) => /^\/(?!\/)[\w/-]*$/.test(next) && next.length < 300;

export const UNREMEMBERED_PAGES = /^\/(api|auth|sign-in|setup)(\/|$)/;

export const rememberablePage = (page: string): string | undefined => {
  if (!isAppPage(page)) return undefined;

  const { pathname } = new URL(page, 'https://pi.invalid');

  return UNREMEMBERED_PAGES.test(pathname) ? undefined : page;
};

/** A retry must not replay an expired, one-time sign-in claim. */
export const resumeAppPage = (page: string): string => {
  if (!isAppPage(page)) return '/';

  const url = new URL(page, 'https://pi.invalid');

  if (url.pathname === LINKED_SIGN_IN_PATH) {
    const next = url.searchParams.get('next');

    return next && isSafeNext(next) ? resumeAppPage(next) : '/';
  }

  return rememberablePage(page) ?? '/';
};

export const signInNext = (page: string | undefined): string | undefined => {
  if (!page) return undefined;

  if (isSafeNext(page)) return page === '/' ? undefined : page;

  if (!isAppPage(page)) return undefined;

  const { pathname } = new URL(page, 'https://pi.invalid');

  return pathname !== '/' && isSafeNext(pathname) ? pathname : undefined;
};

export const MAX_ORIGIN_SUMMARY = 300;

export const LinkMemberSchema = z.object({
  url: z.string(),
  name: z.string(),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
});

export type LinkMember = z.infer<typeof LinkMemberSchema>;

export const LinkSyncSchema = z.object({ todos: z.boolean(), calendar: z.boolean() });

export type LinkSync = z.infer<typeof LinkSyncSchema>;

export const LinkedVmSchema = z.object({
  folder: z.string().check(z.startsWith('/'), z.maxLength(4096)),
  name: z.string().check(z.maxLength(300)),
});

export type LinkedVm = z.infer<typeof LinkedVmSchema>;

const places = z.array(z.object({ url: z.string(), name: z.string() }));

const vmPlaces = {
  vms: z.optional(places),
  forVms: z.optional(z.record(z.string(), places)),
};

export const LinkViewSchema = z.discriminatedUnion('linked', [
  z.object({ linked: z.literal(false), ...vmPlaces }),
  z.object({
    linked: z.literal(true),
    self: z.string(),
    master: z.string(),
    members: z.array(LinkMemberSchema),
    sync: LinkSyncSchema,
    ...vmPlaces,
  }),
]);

export type LinkView = z.infer<typeof LinkViewSchema>;

export const LINK_VERSION = 3;

export const LINK_ACCEPT_PATH = '/api/link/peer/accept';
export const LINK_SYNC_PATH = '/api/link/peer/sync';
export const LINK_MEMBERSHIP_PATH = '/api/link/peer/membership';
export const LINK_CLAIM_PATH = '/api/link/peer/claim';
export const LINK_NOW_PATH = '/api/link/peer/now';
// oxlint-disable-next-line visor/comments -- what older instances answer
/** Says only that what the caller answers at `LINK_NOW_PATH` has changed; older instances don't know it. */
export const LINK_CHANGED_PATH = '/api/link/peer/changed';
export const LINK_LINE_PATH = '/api/link/peer/line';
export const LINK_BACKEND_PATH = '/api/link/peer/backend';
export const LINK_CHAT_PATH = '/api/link/peer/chat';
export const LINK_VM_PATH = '/api/link/peer/vm';
export const LINK_VM_BUNDLE_PATH = '/api/link/peer/vm-bundle';
export const LINK_FROM_VM_PATH = '/api/link/peer/from-vm';
export const LINK_FROM_VM_BUNDLE_PATH = '/api/link/peer/from-vm-bundle';
export const LINK_REPORT_PATH = '/api/link/peer/report';
export const LINK_RECORDS_PATH = '/api/link/peer/records';
export const LINK_CHATS_PATH = '/api/link/peer/chats';
export const LINK_FRAME_CHAT_PATH = '/api/link/peer/frame-chat';
export const LINK_RUN_PATH = '/api/link/peer/run';
export const LINK_RUN_BUNDLE_PATH = '/api/link/peer/run-bundle';
export const LINK_RUN_EXEC_PATH = '/api/link/peer/run-exec';
export const LINK_REPOSITORY_PATH = '/api/link/peer/repository';
export const LINK_TODO_PATH = '/api/link/peer/todo';
export const LINK_DISMISSALS_PATH = '/api/link/peer/dismissals';
export const LINK_USAGE_PATH = '/api/link/peer/usage';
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
  // oxlint-disable-next-line visor/comments -- older instances' wire data
  /** The unread answer's id, so it can be marked read from there. Older instances leave it out. */
  completion: z.optional(z.string()),
  question: z.optional(z.string()),
  remoteWaiting: z.optional(RemoteWaitingSchema),
  snoozedUntil: z.optional(z.string().check(z.refine(isDateString))),
  readable: z.optional(z.literal(true)),
  /**
   * What started the chat when the owner didn't. Older instances leave it out, and an origin this
   * one doesn't know reads as missing rather than losing the instance's whole list.
   */
  origin: z.catch(z.optional(z.enum(CHAT_ORIGINS)), undefined),
  repliedThere: z.optional(z.literal(true)),
  runs: z.catch(z.optional(z.array(RunRowSchema)), undefined),
  activity: z.catch(z.optional(LinkedActivitySchema), undefined),
  updatedAt: z.string(),
});

export type LinkedItem = z.infer<typeof LinkedItemSchema>;

export const LinkedItemsSchema = z.object({
  items: z.array(LinkedItemSchema),
  splits: z.catch(z.optional(z.array(LinkedItemSchema)), undefined),
  commands: z.catch(z.optional(z.number().check(z.int(), z.minimum(0))), undefined),
  standings: z.catch(z.optional(z.record(z.string(), z.string())), undefined),
  vms: z.catch(z.optional(z.array(LinkedVmSchema)), undefined),
});

export type LinkedItems = z.infer<typeof LinkedItemsSchema>;

export type LinkedNow = {
  instance: LinkMember;
  items: LinkedItem[];
  splits?: LinkedItem[];
  error?: string;
}[];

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

const versionText = z.string().check(z.regex(RELEASE_VERSION));

// oxlint-disable-next-line visor/comments -- what older instances answer
/** An instance from before 0.3.0 leaves this out, and can't be told to update. */
export const OwnUpdateSchema = z.object({
  state: z.enum(['ready', 'updating', 'by-hand']),
  to: z.optional(versionText),
  step: z.optional(z.enum(['checking', 'downloading', 'unpacking', 'installing'])),
  percent: z.optional(z.int().check(z.minimum(0), z.maximum(100))),
  package: z.optional(z.enum(LINUX_PACKAGES)),
  error: z.optional(z.string().check(z.maxLength(1000))),
});

export type OwnUpdate = z.infer<typeof OwnUpdateSchema>;

export const BackendStatusSchema = z.object({
  bootId: z.string(),
  available: z.boolean(),
  restarting: z.boolean(),
  error: z.optional(z.string().check(z.overwrite((said) => said.slice(0, 1000)))),
  build: z.optional(z.string().check(z.maxLength(200))),
  sharing: z.optional(z.string().check(z.maxLength(300))),
  update: z.catch(z.optional(OwnUpdateSchema), undefined),
});

export type BackendStatus = z.infer<typeof BackendStatusSchema>;

export const LinkedBackendSchema = z.object({
  url: z.string(),
  backend: z.optional(BackendStatusSchema),
});

export type LinkedBackend = z.infer<typeof LinkedBackendSchema>;

export const LinkClaimSchema = z.object({ claim: z.string() });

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
  action: z.enum(['status', 'restart', 'update']),
  bootId: text,
});

export const KeySchema = z.string().check(z.regex(/^[\w-]{1,200}$/));

export const PassedWordSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(300)),
  age: z.number().check(z.minimum(0)),
});

export type PassedWord = z.infer<typeof PassedWordSchema>;

export const LinkedChatRequestSchema = z.object({
  idempotencyKey: z.optional(z.string().check(z.minLength(1), z.maxLength(300))),
  prompt: z.string().check(z.minLength(1), z.maxLength(MAX_MESSAGE_LENGTH)),
  model: z.optional(ModelChoiceSchema),
  repository: z.optional(z.string().check(z.maxLength(300))),
  guarded: z.optional(z.literal(true)),
  sandboxed: z.optional(z.literal(true)),
  word: z.optional(PassedWordSchema),
  origin: z.object({
    key: KeySchema,
    summary: z.string().check(z.maxLength(MAX_ORIGIN_SUMMARY)),
    path: z.string().check(z.refine(isSafeNext)),
  }),
  continue: z.optional(KeySchema),
});

export type LinkedChatRequest = z.infer<typeof LinkedChatRequestSchema>;

export const VM_PATHS = [
  LINK_CHAT_PATH,
  LINK_RUN_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_REPOSITORY_PATH,
  LINK_REPORT_PATH,
] as const;

export type VmPath = (typeof VM_PATHS)[number];

export const VmBundleRequestSchema = z.object({
  vm: LinkedVmSchema.shape.folder,
  body: z.unknown(),
});

export type VmBundleRequest = z.infer<typeof VmBundleRequestSchema>;

export const VmRequestSchema = z.extend(VmBundleRequestSchema, { path: z.enum(VM_PATHS) });

export type VmRequest = z.infer<typeof VmRequestSchema>;

export const FROM_VM_PATHS = [
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_RUN_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_REPOSITORY_PATH,
] as const;

export type FromVmPath = (typeof FROM_VM_PATHS)[number];

export const MAX_VM_HOPS = 3;

export const FromVmBundleRequestSchema = z.object({
  from: LinkedVmSchema,
  vm: z.optional(LinkedVmSchema.shape.folder),
  body: z.unknown(),
});

export type FromVmBundleRequest = z.infer<typeof FromVmBundleRequestSchema>;

export const FromVmRequestSchema = z.extend(FromVmBundleRequestSchema, {
  hops: z.number().check(z.int(), z.minimum(1)),
  path: z.enum(FROM_VM_PATHS),
});

export type FromVmRequest = z.infer<typeof FromVmRequestSchema>;

const LinkedMessageIdSchema = z.string().check(z.minLength(1), z.maxLength(300));

export const LINKED_ASKS_KEPT = 20;

export const LinkedChatSchema = z.object({
  key: KeySchema,
  summary: z.string(),
  message: z.optional(LinkedMessageIdSchema),
});

export type LinkedChat = z.infer<typeof LinkedChatSchema>;

export const LinkedReportSchema = z.object({
  origin: KeySchema,
  chat: LinkedChatSchema,
  state: z.string().check(z.minLength(1), z.maxLength(200)),
  report: z.string().check(z.maxLength(MAX_MESSAGE_LENGTH)),
  waiting: z.optional(LinkedWaitingSchema),
  removed: z.optional(z.literal(true)),
  owed: z.optional(z.literal(true)),
  heard: z.optional(z.array(LinkedMessageIdSchema).check(z.maxLength(LINKED_ASKS_KEPT))),
  vm: z.optional(LinkedVmSchema.shape.folder),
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
  model: z.optional(z.string()),
  archived: z.optional(z.literal(true)),
  updatedAt: z.string(),
});

export type LinkedChatState = z.infer<typeof LinkedChatStateSchema>;

export const LinkedChatStatesSchema = z.object({ chats: z.array(LinkedChatStateSchema) });

export const RemoteChatSchema = z.object({
  instance: z.object({ url: z.string(), name: z.string() }),
  key: KeySchema,
  summary: z.string(),
  number: z.number(),
  state: z.optional(z.omit(LinkedChatStateSchema, { key: true, summary: true })),
});

export type RemoteChat = z.infer<typeof RemoteChatSchema>;

export const PAIRING_STATES = ['confirm', 'waiting', 'linked', 'failed'] as const;

export type PairingSide = {
  id: string;
  name: string;
  url: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  code?: string;
  state: (typeof PAIRING_STATES)[number];
  toJoin?: true;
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
