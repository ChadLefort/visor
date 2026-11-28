import type { ConversationId, JsonObject, ToolRegistration } from '@earendil-works/pi-durable';
import { mcpEntry, tierAllows } from '@visor/shared/agent-mcp';
import type { McpTier } from '@visor/shared/tool-catalog';

import type { McpSession, McpTool } from './agent-mcp';
import type { McpGate } from './gate';
import type { McpIdentity } from './tokens';

type Described = { tool: Omit<McpTool, 'run'>; tier: McpTier; sequential: boolean };

// Built once for each registration, which lives until Settings or a server change installs anew.
const described = new WeakMap<ToolRegistration, Described | null>();

const describe = (registration: ToolRegistration) => {
  const known = described.get(registration);

  if (known !== undefined) return known;

  const entry = mcpEntry(registration.name);

  const made: Described | null = entry
    ? {
        tool: {
          name: registration.name,
          title: entry.title,
          description: registration.description,
          inputSchema: { type: 'object', properties: {}, ...registration.parameters },
          annotations: entry.annotations,
        },
        tier: entry.tier,
        sequential: registration.executionMode === 'sequential',
      }
    : null;

  described.set(registration, made);

  return made;
};

type Dependencies = {
  gate: Pick<McpGate, 'callable' | 'run'>;
  chatFor: (identity: McpIdentity) => Promise<ConversationId>;
};

/** What a token's tier lets out of its chat's own tools, each run through the chat's tool gate. */
export const visorTools = ({ gate, chatFor }: Dependencies): McpSession => ({
  tools: async (identity) => {
    const chat = await chatFor(identity);

    return (await gate.callable(chat))
      .flatMap((registration): McpTool[] => {
        const found = describe(registration);

        if (!found || !tierAllows(identity.tier, found.tier)) return [];

        return [
          {
            ...found.tool,
            run: (args, signal) =>
              gate.run(
                identity,
                chat,
                { name: registration.name, sequential: found.sequential },
                args as JsonObject,
                signal,
              ),
          },
        ];
      })
      .toSorted((left, right) => left.name.localeCompare(right.name));
  },
});
