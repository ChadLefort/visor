import * as z from 'zod/mini';

/** What Copilot is told when a suggestion is taken, which only counts it as taken. */
export const COPILOT_ACCEPT_COMMAND = 'github.copilot.didAcceptCompletionItem';

const PlaceSchema = z.object({
  line: z.int().check(z.nonnegative()),
  character: z.int().check(z.nonnegative()),
});

/** One suggestion as Copilot sends it: text to put in place of a range, and how to report it. */
export const CopilotSuggestionSchema = z.object({
  insertText: z.string(),
  range: z.object({ start: PlaceSchema, end: PlaceSchema }),
  command: z.optional(z.object({ command: z.string(), arguments: z.optional(z.unknown()) })),
});

export type CopilotSuggestion = z.infer<typeof CopilotSuggestionSchema>;

export const CopilotSuggestionsSchema = z.object({ items: z.array(CopilotSuggestionSchema) });

/** The report that a suggestion was taken, naming it by the id Copilot gave it and nothing else. */
export const CopilotTakenSchema = z.strictObject({
  command: z.literal(COPILOT_ACCEPT_COMMAND),
  arguments: z.tuple([z.string().check(z.minLength(1))]),
});

/** That a suggestion was shown. Copilot only reads its id, so that's all that's sent. */
export const CopilotShownSchema = z.strictObject({
  item: z.strictObject({ command: CopilotTakenSchema }),
});

/** That some of a suggestion was taken: UTF-16 units from its start to the end of what was. */
export const CopilotPartlyTakenSchema = z.strictObject({
  item: z.strictObject({ command: CopilotTakenSchema }),
  acceptedLength: z.int().check(z.positive()),
});

/** What Copilot says about itself. `Error` is signed out or not allowed. */
export const CopilotStatusSchema = z.object({
  busy: z.optional(z.boolean()),
  message: z.optional(z.string()),
  kind: z.optional(z.enum(['Normal', 'Error', 'Warning', 'Inactive'])),
});

export type CopilotStatus = z.infer<typeof CopilotStatusSchema>;

// `unsupported` is a platform GitHub builds no server for.
export const CopilotServerStatusSchema = z.object({
  state: z.enum(['ready', 'missing', 'downloading', 'unsupported']),
  error: z.optional(z.string()),
  /** Removable, unlike a checkout's install. */
  downloaded: z.optional(z.boolean()),
  /** While downloading: the bytes in so far, and the size when GitHub says it. */
  received: z.optional(z.number()),
  total: z.optional(z.number()),
});

export type CopilotServerStatus = z.infer<typeof CopilotServerStatusSchema>;
