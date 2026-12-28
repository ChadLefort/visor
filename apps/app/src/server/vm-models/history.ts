import type {
  Api,
  AssistantMessage,
  AssistantMessageDiagnostic,
  JsonObject,
  Message,
  Model,
} from '@earendil-works/pi-ai';
import * as z from 'zod/mini';

import { areFew } from './limits';

// oxlint-disable-next-line visor/comments -- where pi-claude-code keeps this
/** Where pi-claude-code keeps the reply as Claude sent it, to replay it word for word. */
const REPLAY_RECORD = 'claude-code.native-assistant.v1';

const JsonObjectSchema = z.custom<JsonObject>(
  (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
);

const optionalText = z.optional(z.string());

const CacheControlSchema = z.object({
  type: z.literal('ephemeral'),
  ttl: z.optional(z.enum(['5m', '1h'])),
});

const NativeBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string(), citations: z.optional(z.null()) }),
  z.object({ type: z.literal('thinking'), thinking: z.string(), signature: optionalText }),
  z.object({ type: z.literal('redacted_thinking'), data: z.string() }),
  z.object({
    type: z.literal('tool_use'),
    id: z.string(),
    name: z.string(),
    input: JsonObjectSchema,
    caller: z.optional(z.object({ type: z.literal('direct') })),
  }),
]);

const NativeSystemSchema = z.object({
  role: z.literal('system'),
  content: z.union([
    z.string(),
    z.array(
      z.object({
        type: z.literal('text'),
        text: z.string(),
        cache_control: z.optional(CacheControlSchema),
      }),
    ),
  ]),
});

const RecordSchema = z.object({
  type: z.literal(REPLAY_RECORD),
  timestamp: z.number(),
  details: z.object({
    carrier: z.object({
      version: z.literal(1),
      message: z.object({ role: z.literal('assistant'), content: z.array(NativeBlockSchema) }),
      projection: z.object({
        text: z.string(),
        toolCalls: z.array(z.object({ id: z.string(), name: z.string(), input: JsonObjectSchema })),
      }),
      initialSystemMessages: z.optional(z.array(NativeSystemSchema)),
    }),
  }),
});

const TextSchema = z.object({
  type: z.literal('text'),
  text: z.string(),
  textSignature: optionalText,
});

const ImageSchema = z.object({
  type: z.literal('image'),
  data: z.string().check(z.regex(/^[\w+/=-]*$/)),
  mimeType: z.string().check(z.regex(/^image\/[\w.+-]{1,50}$/)),
});

const ThinkingSchema = z.object({
  type: z.literal('thinking'),
  thinking: z.string(),
  thinkingSignature: optionalText,
  redacted: z.optional(z.boolean()),
});

const ToolCallSchema = z.object({
  type: z.literal('toolCall'),
  id: z.string(),
  name: z.string(),
  arguments: JsonObjectSchema,
  thoughtSignature: optionalText,
  namespace: optionalText,
  argumentsError: optionalText,
});

const toolName = z.string().check(z.maxLength(128));

const ToolSchema = z.object({
  name: toolName,
  description: z.string(),
  parameters: JsonObjectSchema,
  constrainedSampling: z.optional(
    z.union([
      z.literal(false),
      z.object({ type: z.literal('json_schema'), strict: z.enum(['prefer', 'require']) }),
      z.object({
        type: z.literal('grammar'),
        variants: z.object({ openai_lark: optionalText, openai_regex: optionalText }),
      }),
    ]),
  ),
});

const said = z.union([z.string(), z.array(z.union([TextSchema, ImageSchema]))]);

const AssistantSchema = z.object({
  role: z.literal('assistant'),
  content: z.array(z.discriminatedUnion('type', [TextSchema, ThinkingSchema, ToolCallSchema])),
  api: z.string(),
  provider: z.string(),
  model: z.string(),
  responseModel: optionalText,
  responseId: optionalText,
  providerThinkingLevel: optionalText,
  diagnostics: z.optional(z.array(z.unknown())),
  stopReason: z.enum(['pending', 'stop', 'length', 'toolUse', 'error', 'aborted', 'deferred']),
  timestamp: z.number(),
});

const MessageSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('system'),
    content: z.union([z.string(), z.array(TextSchema)]),
    sections: z.optional(z.record(z.string(), z.nullable(z.string()))),
    toolsAdded: z.optional(z.array(ToolSchema)),
    toolsRemoved: z.optional(z.array(z.object({ name: toolName }))),
    timestamp: z.number(),
  }),
  z.object({ role: z.literal('user'), content: said, timestamp: z.number() }),
  AssistantSchema,
  z.object({
    role: z.literal('toolResult'),
    toolCallId: z.string(),
    toolName: z.string(),
    content: z.array(z.union([TextSchema, ImageSchema])),
    isError: z.boolean(),
    timestamp: z.number(),
  }),
]);

export const HistorySchema = z.object({
  messages: z.array(MessageSchema).check(z.refine(areFew)),
});

type AskedMessage = z.infer<typeof MessageSchema>;

type AskedReply = Extract<AskedMessage, { role: 'assistant' }>;

// oxlint-disable-next-line visor/comments -- how pi-ai's OpenAI Responses adapters replay thinking
// They send a thinking block's parsed signature as an item of its own, whatever type it names.
const SENDS_SIGNATURES: ReadonlySet<Api> = new Set([
  'openai-responses',
  'openai-codex-responses',
  'azure-openai-responses',
]);

const ReasoningSchema = z.object({
  type: z.literal('reasoning'),
  id: optionalText,
  summary: z.optional(z.array(z.object({ type: z.literal('summary_text'), text: z.string() }))),
  content: z.nullish(z.array(z.object({ type: z.literal('reasoning_text'), text: z.string() }))),
  encrypted_content: z.nullish(z.string()),
  status: z.nullish(z.enum(['in_progress', 'completed', 'incomplete'])),
});

// oxlint-disable-next-line visor/comments -- how two of pi-ai's adapters replay thinking
// openai-completions sends the JSON in a signature on as it is, and pi-messages sends whole messages.
const SENDS_DETAILS: ReadonlySet<Api> = new Set(['openai-completions', 'pi-messages']);

const detail = {
  id: z.nullish(z.string()),
  format: optionalText,
  index: z.optional(z.number()),
};

const DetailSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reasoning.summary'), summary: z.string(), ...detail }),
  z.object({ type: z.literal('reasoning.encrypted'), data: z.string(), ...detail }),
  z.object({
    type: z.literal('reasoning.text'),
    text: z.string(),
    signature: z.nullish(z.string()),
    ...detail,
  }),
]);

const SignatureSchema = z.union([
  ReasoningSchema,
  DetailSchema,
  z.array(DetailSchema),
  z.object({ field: optionalText, reasoning_opaque: z.string() }),
]);

const knownIn = (schema: z.ZodMiniType, signature: string) => {
  try {
    const known = schema.safeParse(JSON.parse(signature));

    return known.success ? JSON.stringify(known.data) : undefined;
  } catch {
    return undefined;
  }
};

const isJson = (signature: string) => /^\s*[[{]/.test(signature);

const detailsOf = (signature: string | undefined) =>
  signature && isJson(signature) ? knownIn(SignatureSchema, signature) : signature;

type Block = AskedReply['content'][number];

const blockFor = (block: Block, api: Api): Block[] => {
  if (SENDS_SIGNATURES.has(api) && block.type === 'thinking' && block.thinkingSignature) {
    const thinkingSignature = knownIn(ReasoningSchema, block.thinkingSignature);

    return thinkingSignature ? [{ ...block, thinkingSignature }] : [];
  }

  if (!SENDS_DETAILS.has(api)) return [block];

  if (block.type === 'thinking') {
    return [{ ...block, thinkingSignature: detailsOf(block.thinkingSignature) }];
  }

  return block.type === 'toolCall'
    ? [{ ...block, thoughtSignature: detailsOf(block.thoughtSignature) }]
    : [block];
};

export const noUsage = (): AssistantMessage['usage'] => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

export const replayRecordOf = (
  diagnostics: readonly unknown[] = [],
): AssistantMessageDiagnostic[] =>
  diagnostics.flatMap((diagnostic) => {
    const record = RecordSchema.safeParse(diagnostic);

    return record.success ? [record.data] : [];
  });

const replyOf = ({ diagnostics, content, ...reply }: AskedReply, api: Api): AssistantMessage => {
  const record = replayRecordOf(diagnostics);

  return {
    ...reply,
    content: content.flatMap((block) => blockFor(block, api)),
    ...(record.length ? { diagnostics: record } : {}),
    usage: noUsage(),
  };
};

// oxlint-disable-next-line visor/comments -- anything in the VM can write these messages
/**
 * A chat's earlier messages, as code in the VM sent them. Only known fields come through, so nothing
 * in them can add a tool, a file or an address to the request this computer signs in for.
 */
export const historyFor = (
  { messages }: z.infer<typeof HistorySchema>,
  { api }: Pick<Model<Api>, 'api'>,
): Message[] =>
  messages.map((message) => (message.role === 'assistant' ? replyOf(message, api) : message));
