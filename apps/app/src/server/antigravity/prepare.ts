import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  AgentDoc,
  type AgentState,
  configure,
  type Conversation,
  type ConversationId,
  type Harness,
  type Tx,
} from '@earendil-works/pi-durable';
import { ANTIGRAVITY } from '@visor/shared/agent-turn';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';

import { BoardDoc } from '@/server/workflow/documents';

// The Antigravity turn is offered the way `tool_search` loads a tool: the provider asks for it in
// place of a reply.
const offerTurn = (agent: AgentState, on: boolean) => {
  const name = TOOL_NAMES.antigravity;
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

// Antigravity keeps its own conversation and summarizes it itself, so Visor's summaries stay off.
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

/**
 * `configure` for a conversation that takes a model, which also fits it to that model: on Antigravity
 * it gets the turn tool and no compaction of Visor's own, on any other it gets neither.
 */
const fitToModel = async (tx: Tx, id: ConversationId) => {
  const agent = await tx.doc(AgentDoc, id);
  const on = agent.model?.provider === ANTIGRAVITY;

  offerTurn(agent, on);
  keepCompactionOff(agent, on);
};

export const configureModel = async (
  tx: Tx,
  id: ConversationId,
  change: Parameters<typeof configure>[2],
) => {
  await configure(tx, id, change);
  await fitToModel(tx, id);
};

/** Chats made while Antigravity was only a model are fitted to it once Visor starts. */
export const fitAntigravityChats = async (harness: Harness, root: Conversation) => {
  const context = BACKGROUND_CONTEXT;
  const ids = Object.values((await harness.snapshot(BoardDoc, root.id, context))?.tickets ?? {});
  const fitting: ConversationId[] = [];

  for (const id of ids)
    if ((await harness.snapshot(AgentDoc, id, context))?.model?.provider === ANTIGRAVITY)
      fitting.push(id);

  await root.commit(async (tx) => {
    for (const id of fitting) await fitToModel(tx, id);
  }, context);
};
