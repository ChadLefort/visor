import { BACKGROUND_CONTEXT, type Context, withAbortSignal } from '@earendil-works/chord/context';
import type {
  ConversationId,
  Harness,
  ToolExecutionApi,
  ToolExecutionResult,
  ToolRegistration,
} from '@earendil-works/pi-durable';
import { mcpEntry } from '@visor/shared/agent-mcp';

import { ItemDoc } from '@/server/workflow/documents';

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
  root: () => { id: ConversationId };
};

// Every client calls as the owner with no chat around it. The owner's tools ask which chat they're
// in only to know it has no project, so the call says it's in one that has none; a tool that wants
// more of a chat's than that is left out of the list.
const callerApi = ({ harness, root }: CallerContext) =>
  new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'conversationId') return root().id;

        if (name === 'commit') return harness().commit.bind(harness());

        if (name === 'snapshot')
          return (doc: unknown, id: ConversationId, context: Context) =>
            doc === ItemDoc && id === root().id
              ? { item: { kind: 'chat' } }
              : harness().snapshot(doc as typeof ItemDoc, id, context);

        throw new Error('This tool needs a Visor chat.');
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

      const tool = describeTool(registration, async (args, signal) => {
        try {
          return fromResult(
            await registration.execute(
              args,
              callerApi(caller),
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
