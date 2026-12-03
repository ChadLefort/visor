import type { ConversationId, JsonObject, ToolRegistration } from '@earendil-works/pi-durable';
import { mcpEntry } from '@visor/shared/tools/agent-mcp';

import type { McpSession, McpTool, McpToolResult } from './agent-mcp';
import type { McpGate } from './gate';
import type { McpIdentity } from './tokens';

type Described = {
  tool: Pick<McpTool, 'name' | 'description' | 'inputSchema'>;
  sequential: boolean;
};

// Built once for each registration, which lives until Settings or a server change installs anew.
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

const refusedAction = (name: string, actions: readonly string[]): McpToolResult => ({
  content: [
    {
      type: 'text',
      text: `This token's tier lets ${name} take only ${actions.map((action) => `\`${action}\``).join(', ')} as its action.`,
    },
  ],
  isError: true,
});

const allowed = (actions: readonly string[] | undefined, args: JsonObject) =>
  !actions || (typeof args.action === 'string' && actions.includes(args.action));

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
            inputSchema: withActions(tool.inputSchema, actions),
            annotations: entry.annotations,
            run: async (args, signal) =>
              allowed(actions, args)
                ? gate.run(identity, chat, { name: registration.name, sequential }, args, signal)
                : refusedAction(registration.name, actions ?? []),
          },
        ];
      })
      .toSorted((left, right) => left.name.localeCompare(right.name));
  },
});
