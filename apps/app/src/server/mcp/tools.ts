import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import type {
  ConversationId,
  Harness,
  ToolExecutionApi,
  ToolExecutionResult,
  ToolRegistration,
} from '@earendil-works/pi-durable';
import { mcpEntry } from '@visor/shared/agent-mcp';

import type { McpSession, McpTool, McpToolResult } from './agent-mcp';

type Content = McpToolResult['content'];

const textBlock = (text: string): Content => (text ? [{ type: 'text', text }] : []);

const errorResult = (error: unknown): McpToolResult => ({
  content: textBlock(error instanceof Error ? error.message : 'The tool failed.'),
  isError: true,
});

const contentOf = (output: ToolExecutionResult['output']): Content =>
  (output ?? []).map((block) =>
    block.type === 'image'
      ? { type: 'image', data: block.data, mimeType: block.mimeType }
      : { type: 'text', text: block.text },
  );

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fromResult = ({ output, structuredOutput, isError }: ToolExecutionResult): McpToolResult => ({
  content: contentOf(output),
  ...(isObject(structuredOutput) ? { structured: structuredOutput } : {}),
  isError: isError === true,
});

const STANDARD_FORMATS = new Set(['date-time', 'date', 'time', 'email', 'uri', 'uuid']);

// The SDK's validator warns about formats it doesn't know, and the tool checks them itself.
const clone = <T>(schema: T): T =>
  JSON.parse(JSON.stringify(schema), (key, value: unknown) =>
    key === 'format' && typeof value === 'string' && !STANDARD_FORMATS.has(value)
      ? undefined
      : value,
  );

const describeTool = (registration: ToolRegistration, run: McpTool['run']): McpTool | undefined => {
  const entry = mcpEntry(registration.name);

  if (!entry) return undefined;

  return {
    name: registration.name,
    title: entry.title,
    description: registration.description,
    inputSchema: { type: 'object', properties: {}, ...clone(registration.parameters) },
    ...(registration.structuredOutputSchema
      ? { outputSchema: clone(registration.structuredOutputSchema) as McpTool['outputSchema'] }
      : {}),
    annotations: entry.annotations,
    run,
  };
};

export type CallerContext = {
  harness: () => Pick<Harness, 'snapshot' | 'commit'>;
  /** The chat a request's calls run in. */
  chatFor: (request: Request | undefined) => Promise<ConversationId>;
};

// A call runs as the owner in a chat, which is all the tools ask of their call: its chat's id and
// the documents it holds. One that wants more of a call says so.
const callerApi = (harness: ReturnType<CallerContext['harness']>, chat: ConversationId) =>
  new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'conversationId') return chat;

        if (name === 'commit') return harness.commit.bind(harness);

        if (name === 'snapshot') return harness.snapshot.bind(harness);

        throw new Error("This tool can't run from an MCP call.");
      },
    },
  ) as unknown as ToolExecutionApi;

/** The tools Visor hands out, from the ones it has registered now. */
export const visorTools = (
  registrations: () => readonly ToolRegistration[],
  caller: CallerContext,
): McpSession => ({
  tools: async () =>
    registrations().flatMap((registration) => {
      if (registration.callers && !registration.callers.includes('tools')) return [];

      const tool = describeTool(registration, async (args, { signal, request }) => {
        try {
          return fromResult(
            await registration.execute(
              args,
              callerApi(caller.harness(), await caller.chatFor(request)),
              withAbortSignal(signal, BACKGROUND_CONTEXT),
            ),
          );
        } catch (error) {
          return errorResult(error);
        }
      });

      return tool ? [tool] : [];
    }),
});
