import * as z from 'zod/mini';

import { editorApiPath } from '../code/paths';
import { isAppPage } from '../navigation/app-page';
import { PUSH_ROUTES } from '../notifications/push';
import { dashboardEventsPath } from './transport';

export const MULTIPLEX_STREAM_PATH = '/api/streams';
// oxlint-disable-next-line visor/comments -- a tab can hold nine Rex windows, and each split streams its terminal and its chat view
export const MAX_MULTIPLEX_CHANNELS = 128;
export const MAX_MULTIPLEX_SESSIONS = 64;

export const MULTIPLEX_EVENTS = {
  session: 'session',
  channelOpen: 'channel-open',
  channelEvent: 'channel-event',
  channelEnd: 'channel-end',
  ping: 'ping',
} as const;

export const multiplexOpenPath = (id: string) => `${MULTIPLEX_STREAM_PATH}/${id}/open`;

export const multiplexClosePath = (id: string) => `${MULTIPLEX_STREAM_PATH}/${id}/close`;

export const ChannelIdSchema = z.string().check(z.minLength(1), z.maxLength(64));

export const ChannelOpenEventSchema = z.object({ id: ChannelIdSchema });

export const ChannelMessageEventSchema = z.object({
  id: ChannelIdSchema,
  event: z.string(),
  data: z.string(),
});

export const ChannelEndEventSchema = z.object({
  id: ChannelIdSchema,
  reason: z.enum(['refused', 'ended', 'evicted']),
});

export type ChannelEndReason = z.infer<typeof ChannelEndEventSchema>['reason'];

export const RejectedChannelSchema = z.object({
  id: ChannelIdSchema,
  reason: z.enum(['invalid', 'full']),
});

export type RejectedChannel = z.infer<typeof RejectedChannelSchema>;

export const StreamOpenResponseSchema = z.object({
  ok: z.boolean(),
  rejected: z.optional(z.array(RejectedChannelSchema)),
});

const EXACT_STREAM_PATHS = new Set([
  dashboardEventsPath(),
  `/api${PUSH_ROUTES.notices}`,
  '/api/needs/events',
  '/api/rex/events',
  editorApiPath('changes'),
  editorApiPath('lspEvents'),
]);

const PATTERN_STREAM_PATHS = [
  /^\/api\/tickets\/[^/]+\/events$/,
  /^\/api\/terminals\/[^/]+\/events$/,
  /^\/api\/terminals\/[^/]+\/chat\/events$/,
  /^\/api\/rex\/blocks\/[^/]+\/[^/]+\/events$/,
  /^\/api\/rex\/blocks\/[^/]+\/[^/]+\/chat\/events$/,
];

const ENCODED_SEPARATOR = /%2f|%5c/i;
const DUMMY_ORIGIN = 'http://local.invalid';

export const isMultiplexedStreamPath = (path: string): boolean => {
  if (!isAppPage(path) || path.includes('#')) return false;

  const rawPathname = path.split('?', 1)[0] ?? '';

  if (
    ENCODED_SEPARATOR.test(rawPathname) ||
    rawPathname.split('/').some((segment) => segment === '.' || segment === '..')
  ) {
    return false;
  }

  let parsed: URL;

  try {
    parsed = new URL(path, DUMMY_ORIGIN);
  } catch {
    return false;
  }

  if (parsed.origin !== DUMMY_ORIGIN || parsed.pathname !== rawPathname) {
    return false;
  }

  return (
    EXACT_STREAM_PATHS.has(parsed.pathname) ||
    PATTERN_STREAM_PATHS.some((pattern) => pattern.test(parsed.pathname))
  );
};
