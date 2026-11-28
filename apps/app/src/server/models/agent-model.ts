import {
  AgentDoc,
  type AgentState,
  configure,
  type ConversationId,
  type Tx,
} from '@earendil-works/pi-durable';

import { providerTraits, TURN_TOOLS } from './provider-traits';

// A provider's turn is offered the way `tool_search` loads a tool: the provider asks for it in
// place of a reply. Pi Durable offers a model only what the conversation's own state names.
const offerTurn = (agent: AgentState, name: string, on: boolean) => {
  const { modelTools } = agent;

  if (Array.isArray(modelTools)) {
    const without = modelTools.filter((tool) => tool !== name);

    if (on) {
      if (!modelTools.includes(name)) modelTools.push(name);
    } else if (without.length !== modelTools.length) agent.modelTools = without;

    return;
  }

  const added = (modelTools?.add ?? []).filter((tool) => tool !== name);
  const add = on ? [...added, name] : added;

  if (!on && add.length === (modelTools?.add ?? []).length) return;

  if (add.length || modelTools?.remove)
    agent.modelTools = { ...(modelTools?.remove ? { remove: [...modelTools.remove] } : {}), add };
  else delete agent.modelTools;
};

// A provider that is the agent keeps its own conversation and summarizes it itself, so Visor's
// summaries stay off.
const keepCompactionOff = (agent: AgentState, on: boolean) => {
  if (on) {
    agent.compaction = { ...agent.compaction, enabled: false };

    return;
  }

  if (agent.compaction?.enabled !== false) return;

  const { enabled: _enabled, ...rest } = agent.compaction;

  if (Object.keys(rest).length) agent.compaction = rest;
  else delete agent.compaction;
};

const fitToModel = async (tx: Tx, id: ConversationId) => {
  const agent = await tx.doc(AgentDoc, id);
  const { turnTool } = providerTraits(agent.model?.provider);

  for (const name of TURN_TOOLS) offerTurn(agent, name, name === turnTool);

  keepCompactionOff(agent, turnTool !== undefined);
};

/** Sets a conversation's model, with what that model's provider needs of the conversation. */
export const configureModel = async (
  tx: Tx,
  id: ConversationId,
  change: Parameters<typeof configure>[2],
) => {
  await configure(tx, id, change);
  await fitToModel(tx, id);
};
