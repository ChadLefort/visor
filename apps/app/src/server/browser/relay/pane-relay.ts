import { LinkedPartitionSchema } from '@visor/shared/browser/browser-partition';
import * as z from 'zod/mini';

export const PANE_LINK_PATH = '/api/link/pane';

const ConversationSchema = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,100}$/));

const ScreenSchema = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,200}$/));

export const PANE_NODE_CHARS = 400;

const NodeSchema = z.string().check(z.minLength(1), z.maxLength(PANE_NODE_CHARS));

export const PANE_ADDRESS_CHARS = 8192;

const WebAddressSchema = z.string().check(z.minLength(1), z.maxLength(PANE_ADDRESS_CHARS));

const TabSchema = z.object({ id: z.string(), url: z.string(), title: z.string() });

const PaneBrowserSchema = z.object({
  id: z.string(),
  url: z.string(),
  tabs: z.array(TabSchema),
  active: z.string(),
  partition: LinkedPartitionSchema,
});

const TextSchema = z.object({ text: z.string() });

const KIB = 1024;

export const PANE_STATE_BATCH = 50;

export const PANE_SNAPSHOT_CHARS = 512 * KIB;

/** The longest base64 screenshot a pane sends, leaving room under its reply limit for the JSON. */
export const PANE_IMAGE_CHARS = 1_280_000;

export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg'] as const;

export const PANE_TYPE_CHARS = 4096;

export const PANE_KEYS_CHARS = 200;

const IMAGE_STARTS = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/' } as const;

const operation = <
  K extends 'pane' | 'page',
  S extends z.core.$ZodType<object>,
  R extends z.core.$ZodType,
>(entry: {
  kind: K;
  suffix: string;
  request: S;
  response: R;
  limit: number;
  responseLimit: number;
  deadlineMs: number;
}) => entry;

const STEP = {
  conversation: ConversationSchema,
  screen: ScreenSchema,
  report: z.optional(z.boolean()),
};

const STEP_ANSWER = {
  response: TextSchema,
  limit: 8 * KIB,
  responseLimit: 16 * KIB,
  deadlineMs: 30_000,
};

export const PANE_OPERATIONS = {
  open: operation({
    kind: 'pane',
    suffix: '/open',
    request: z.object({ conversation: ConversationSchema, url: z.optional(WebAddressSchema) }),
    response: z.object({ browser: PaneBrowserSchema, screen: z.optional(ScreenSchema) }),
    limit: 16 * KIB,
    responseLimit: 64 * KIB,
    deadlineMs: 25_000,
  }),
  state: operation({
    kind: 'pane',
    suffix: '/state',
    request: z.object({
      conversations: z.array(ConversationSchema).check(z.maxLength(PANE_STATE_BATCH)),
    }),
    response: z.object({ browsers: z.record(ConversationSchema, PaneBrowserSchema) }),
    limit: 8 * KIB,
    responseLimit: 256 * KIB,
    deadlineMs: 5000,
  }),
  tab: operation({
    kind: 'pane',
    suffix: '/tab',
    request: z.object({
      conversation: ConversationSchema,
      action: z.enum(['add', 'select', 'close']),
      tab: z.string(),
    }),
    response: z.object({ browser: z.nullable(PaneBrowserSchema) }),
    limit: KIB,
    responseLimit: 64 * KIB,
    deadlineMs: 20_000,
  }),
  close: operation({
    kind: 'pane',
    suffix: '/close',
    request: z.object({ conversation: ConversationSchema }),
    response: z.object({}),
    limit: KIB,
    responseLimit: 256,
    deadlineMs: 5000,
  }),
  list: operation({
    kind: 'page',
    suffix: '/list',
    request: z.object({ conversation: ConversationSchema }),
    response: z.object({
      pages: z.array(z.object({ screen: ScreenSchema, url: z.string() })).check(z.maxLength(200)),
    }),
    limit: KIB,
    responseLimit: 256 * KIB,
    deadlineMs: 10_000,
  }),
  navigate: operation({
    kind: 'page',
    suffix: '/navigate',
    request: z.object({
      conversation: ConversationSchema,
      screen: ScreenSchema,
      url: WebAddressSchema,
    }),
    response: TextSchema,
    limit: 16 * KIB,
    responseLimit: 4 * KIB,
    deadlineMs: 30_000,
  }),
  snapshot: operation({
    kind: 'page',
    suffix: '/snapshot',
    request: z.object({
      conversation: ConversationSchema,
      screen: ScreenSchema,
      interactive: z.optional(z.boolean()),
      within: z.optional(NodeSchema),
      find: z.optional(NodeSchema),
      changes: z.optional(z.boolean()),
      waitFor: z.optional(NodeSchema),
      whole: z.optional(z.boolean()),
    }),
    response: z.object({ text: z.string().check(z.maxLength(PANE_SNAPSHOT_CHARS)) }),
    limit: 4 * KIB,
    responseLimit: PANE_SNAPSHOT_CHARS + 88 * KIB,
    deadlineMs: 30_000,
  }),
  screenshot: operation({
    kind: 'page',
    suffix: '/screenshot',
    request: z.object({
      conversation: ConversationSchema,
      screen: ScreenSchema,
      node: z.optional(NodeSchema),
      detail: z.optional(z.boolean()),
    }),
    response: z
      .object({
        note: z.optional(z.string().check(z.maxLength(200))),
        image: z.string().check(
          z.minLength(32),
          z.maxLength(PANE_IMAGE_CHARS),
          z.regex(/^[A-Za-z0-9+/]*={0,2}$/),
          z.refine((value) => value.length % 4 === 0),
        ),
        mimeType: z.enum(SCREENSHOT_TYPES),
        width: z.int().check(z.gte(1)),
        height: z.int().check(z.gte(1)),
      })
      .check(z.refine(({ image, mimeType }) => image.startsWith(IMAGE_STARTS[mimeType]))),
    limit: 4 * KIB,
    responseLimit: PANE_IMAGE_CHARS + 20_000,
    deadlineMs: 30_000,
  }),
  click: operation({
    kind: 'page',
    suffix: '/click',
    request: z.object({ ...STEP, node: NodeSchema, accept: z.optional(z.boolean()) }),
    ...STEP_ANSWER,
  }),
  type: operation({
    kind: 'page',
    suffix: '/type',
    request: z.object({
      ...STEP,
      node: NodeSchema,
      text: z.string().check(z.maxLength(PANE_TYPE_CHARS)),
    }),
    ...STEP_ANSWER,
  }),
  hover: operation({
    kind: 'page',
    suffix: '/hover',
    request: z.object({ ...STEP, node: NodeSchema }),
    ...STEP_ANSWER,
  }),
  choose: operation({
    kind: 'page',
    suffix: '/choose',
    request: z.object({ ...STEP, node: NodeSchema, text: NodeSchema }),
    ...STEP_ANSWER,
  }),
  press: operation({
    kind: 'page',
    suffix: '/press',
    request: z.object({
      ...STEP,
      node: z.optional(NodeSchema),
      keys: z.string().check(z.minLength(1), z.maxLength(PANE_KEYS_CHARS)),
      accept: z.optional(z.boolean()),
    }),
    ...STEP_ANSWER,
  }),
} as const;

export type PaneOperation = keyof typeof PANE_OPERATIONS;

export type PaneRequest<O extends PaneOperation> = z.input<(typeof PANE_OPERATIONS)[O]['request']>;

export type PaneResponse<O extends PaneOperation> = z.output<
  (typeof PANE_OPERATIONS)[O]['response']
>;
