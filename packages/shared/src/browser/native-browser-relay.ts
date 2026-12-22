import * as z from 'zod/mini';

import { JsonObjectSchema } from '../wire';

export const BROWSER_RELAY_ROUTES = {
  events: '/browser/relay/events',
  reply: '/browser/relay/reply',
  event: '/browser/relay/event',
} as const;

export const BROWSER_RELAY_COMMAND = 'command';

export const BROWSER_RELAY_HOST_LIMIT = 8;

export const BROWSER_RELAY_REPLY_BYTES = 36 * 1024 * 1024;

export const BROWSER_RELAY_EVENT_BYTES = 256 * 1024;

export const BROWSER_RELAY_ERROR_TOO_LARGE = 'response-too-large';

export const BROWSER_PAGE_METHODS = [
  'Page.getFrameTree',
  'Page.navigate',
  'Page.resetNavigationHistory',
  'Page.createIsolatedWorld',
  'Accessibility.getFullAXTree',
  'DOM.resolveNode',
  'Runtime.callFunctionOn',
  'Runtime.evaluate',
  'DOM.enable',
  'Overlay.enable',
  'Overlay.setInspectMode',
  'Page.captureScreenshot',
  'Page.enable',
  'Page.setLifecycleEventsEnabled',
  'Network.enable',
  'Target.setAutoAttach',
] as const;

export const BROWSER_PAGE_EVENTS = [
  'DOM.documentUpdated',
  'Overlay.inspectNodeRequested',
  'Overlay.inspectModeCanceled',
  'Page.lifecycleEvent',
  'Network.requestWillBeSent',
  'Network.loadingFinished',
  'Network.loadingFailed',
  'Target.attachedToTarget',
] as const;

export const BrowserRelayHostSchema = z.strictObject({ host: z.uuid() });

export const BrowserRelayTargetSchema = z.strictObject({
  id: z.string().check(z.minLength(1), z.maxLength(200), z.regex(/^[a-zA-Z0-9_-]+$/)),
  title: z.string().check(z.maxLength(8192)),
  url: z.string().check(z.maxLength(8192)),
  faviconUrl: z.optional(z.string().check(z.maxLength(8192))),
});

export type BrowserRelayTarget = z.output<typeof BrowserRelayTargetSchema>;

export const BrowserRelayTargetsSchema = z.strictObject({
  targets: z.array(BrowserRelayTargetSchema).check(z.maxLength(200)),
});

export const BrowserRelayReplySchema = z.strictObject({
  host: z.uuid(),
  requestId: z.uuid(),
  result: z.optional(z.unknown()),
  error: z.optional(z.string().check(z.maxLength(1000))),
});

export type BrowserRelayReply = z.output<typeof BrowserRelayReplySchema>;

export const BrowserRelayEventSchema = z.strictObject({
  host: z.uuid(),
  sessionId: z.uuid(),
  method: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
  params: z.optional(JsonObjectSchema),
  detached: z.optional(z.boolean()),
});

export type BrowserRelayEvent = z.output<typeof BrowserRelayEventSchema>;

export type BrowserRelayCommand =
  | { kind: 'list'; requestId: string }
  | { kind: 'open'; requestId: string; sessionId: string; targetId: string }
  | {
      kind: 'send';
      requestId: string;
      sessionId: string;
      method: string;
      params: Record<string, unknown>;
      cdpSessionId?: string;
    }
  | { kind: 'close'; sessionId: string };
