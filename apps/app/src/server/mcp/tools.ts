import type { ConversationId, JsonObject, ToolRegistration } from '@earendil-works/pi-durable';
import { mcpCallAllowed, mcpEntry } from '@visor/shared/tools/agent-mcp';
import { byToolOrder, toolActions } from '@visor/shared/tools/tool-catalog';

import type { McpSession, McpTool, McpToolResult } from './agent-mcp';
import type { McpGate } from './gate';
import type { McpIdentity } from './tokens';

type Described = {
  tool: Pick<McpTool, 'name' | 'description' | 'inputSchema'>;
  sequential: boolean;
};

const described = new WeakMap<ToolRegistration, Described>();

const describe = (registration: ToolRegistration) => {
  const known = described.get(registration);

  if (known) return known;

  const made: Described = {
    tool: {
      name: registration.name,
      description: registration.description,
      inputSchema: { type: 'object', properties: {}, ...registration.parameters },
    },
    sequential: registration.executionMode === 'sequential',
  };

  described.set(registration, made);

  return made;
};

const withActions = (schema: McpTool['inputSchema'], actions: readonly string[] | undefined) =>
  actions
    ? { ...schema, properties: { ...schema.properties, action: { type: 'string', enum: actions } } }
    : schema;

const onlyActions = (name: string, actions: readonly string[]) =>
  `This token's tier lets ${name} take only ${actions.map((action) => `\`${action}\``).join(', ')} as its action.`;

const refusedAction = (name: string, actions: readonly string[]): McpToolResult => ({
  content: [{ type: 'text', text: onlyActions(name, actions) }],
  isError: true,
});

const describedFor = (
  { name, description }: Described['tool'],
  actions: readonly string[] | undefined,
) =>
  actions && actions.length < toolActions(name).length
    ? `${onlyActions(name, actions)} ${description}`
    : description;

const allowed = (actions: readonly string[] | undefined, args: JsonObject) =>
  !actions || (typeof args.action === 'string' && actions.includes(args.action));

const REFUSED_WRITE: McpToolResult = {
  content: [{ type: 'text', text: "This token's tier can't write files. Leave out `path`." }],
  isError: true,
};

const refusal = (
  name: string,
  actions: readonly string[] | undefined,
  args: JsonObject,
  identity: McpIdentity,
) => {
  if (!allowed(actions, args)) return refusedAction(name, actions ?? []);

  return mcpCallAllowed(name, args, identity.tier) ? undefined : REFUSED_WRITE;
};

type Dependencies = {
  gate: Pick<McpGate, 'callable' | 'run'>;
  chatFor: (identity: McpIdentity) => Promise<ConversationId>;
};

export const visorTools = ({ gate, chatFor }: Dependencies): McpSession => ({
  tools: async (identity) => {
    const chat = await chatFor(identity);

    return (await gate.callable(chat))
      .flatMap((registration): McpTool[] => {
        const entry = mcpEntry(registration.name, identity.tier);

        if (!entry) return [];

        const { tool, sequential } = describe(registration);
        const { actions } = entry;

        return [
          {
            ...tool,
            title: entry.title,
            description: describedFor(tool, actions),
            inputSchema: withActions(tool.inputSchema, actions),
            annotations: entry.annotations,
            run: async (args, signal) =>
              refusal(registration.name, actions, args, identity) ??
              gate.run(identity, chat, { name: registration.name, sequential }, args, signal),
          },
        ];
      })
      .toSorted(byToolOrder);
  },
});
