import * as z from 'zod/mini';

import { BrowserPartitionSchema } from './browser-partition';

export const PANE_LINK_PATH = '/api/link/pane';

const ConversationSchema = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,100}$/));

const ScreenSchema = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,200}$/));

const NodeSchema = z.string().check(z.regex(/^e[0-9]{1,18}$/));

const WebAddressSchema = z.string().check(z.minLength(1), z.maxLength(8192));

const TabSchema = z.object({ id: z.string(), url: z.string(), title: z.string() });

const PaneBrowserSchema = z.object({
  id: z.string(),
  url: z.string(),
  tabs: z.array(TabSchema),
  active: z.string(),
  partition: BrowserPartitionSchema,
});

const TextSchema = z.object({ text: z.string() });

const KIB = 1024;

// Leaves room under the screenshot's reply limit for the rest of its JSON.
const MAX_IMAGE_CHARS = 1_280_000;

const SCREENSHOT_TYPES = ['image/png', 'image/jpeg'] as const;

const IMAGE_STARTS = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/' } as const;

const operation = <S extends z.core.$ZodType<object>, R extends z.core.$ZodType>(
  suffix: string,
  request: S,
  response: R,
  limit: number,
  responseLimit: number,
  deadlineMs: number,
) => ({ suffix, request, response, limit, responseLimit, deadlineMs });

export const PANE_OPERATIONS = {
  open: operation(
    '/open',
    z.object({ conversation: ConversationSchema, url: z.optional(WebAddressSchema) }),
    z.object({ browser: PaneBrowserSchema, screen: z.optional(ScreenSchema) }),
    16 * KIB,
    64 * KIB,
    25_000,
  ),
  state: operation(
    '/state',
    z.object({ conversations: z.array(ConversationSchema).check(z.maxLength(50)) }),
    z.object({ browsers: z.record(ConversationSchema, PaneBrowserSchema) }),
    8 * KIB,
    256 * KIB,
    5000,
  ),
  tab: operation(
    '/tab',
    z.object({
      conversation: ConversationSchema,
      action: z.enum(['add', 'select', 'close']),
      tab: z.string(),
    }),
    z.object({ browser: z.nullable(PaneBrowserSchema) }),
    KIB,
    64 * KIB,
    20_000,
  ),
  close: operation(
    '/close',
    z.object({ conversation: ConversationSchema }),
    z.object({}),
    KIB,
    256,
    5000,
  ),
  list: operation(
    '/list',
    z.object({ conversation: ConversationSchema }),
    z.object({
      pages: z.array(z.object({ screen: ScreenSchema, url: z.string() })).check(z.maxLength(200)),
    }),
    KIB,
    256 * KIB,
    10_000,
  ),
  navigate: operation(
    '/navigate',
    z.object({ conversation: ConversationSchema, screen: ScreenSchema, url: WebAddressSchema }),
    TextSchema,
    16 * KIB,
    4 * KIB,
    30_000,
  ),
  snapshot: operation(
    '/snapshot',
    z.object({
      conversation: ConversationSchema,
      screen: ScreenSchema,
      interactive: z.optional(z.boolean()),
      within: z.optional(NodeSchema),
      changes: z.optional(z.boolean()),
    }),
    z.object({ text: z.string().check(z.maxLength(512 * KIB)) }),
    KIB,
    600 * KIB,
    30_000,
  ),
  screenshot: operation(
    '/screenshot',
    z.object({ conversation: ConversationSchema, screen: ScreenSchema }),
    z
      .object({
        image: z.string().check(
          z.minLength(32),
          z.maxLength(MAX_IMAGE_CHARS),
          z.regex(/^[A-Za-z0-9+/]*={0,2}$/),
          z.refine((value) => value.length % 4 === 0),
        ),
        mimeType: z.enum(SCREENSHOT_TYPES),
        width: z.int().check(z.gte(1)),
        height: z.int().check(z.gte(1)),
      })
      .check(z.refine(({ image, mimeType }) => image.startsWith(IMAGE_STARTS[mimeType]))),
    KIB,
    1_300_000,
    30_000,
  ),
  click: operation(
    '/click',
    z.object({ conversation: ConversationSchema, screen: ScreenSchema, node: NodeSchema }),
    TextSchema,
    KIB,
    4 * KIB,
    30_000,
  ),
  type: operation(
    '/type',
    z.object({
      conversation: ConversationSchema,
      screen: ScreenSchema,
      node: NodeSchema,
      text: z.string().check(z.maxLength(4096)),
    }),
    TextSchema,
    8 * KIB,
    4 * KIB,
    30_000,
  ),
} as const;

export type PaneOperation = keyof typeof PANE_OPERATIONS;

export type PaneRequest<O extends PaneOperation> = z.input<(typeof PANE_OPERATIONS)[O]['request']>;

export type PaneResponse<O extends PaneOperation> = z.output<
  (typeof PANE_OPERATIONS)[O]['response']
>;
