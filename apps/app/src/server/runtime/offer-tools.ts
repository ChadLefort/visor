import { AgentDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';

// oxlint-disable-next-line visor/comments
// Offered tools stay on for the rest of the conversation so the provider's cached prompt changes once.
export const offerTools = async (
  tx: Tx,
  conversationId: ConversationId,
  names: readonly string[],
) => {
  const agent = await tx.doc(AgentDoc, conversationId);
  const { modelTools } = agent;

  if (Array.isArray(modelTools)) {
    for (const name of names) if (!modelTools.includes(name)) modelTools.push(name);

    return;
  }

  const added = names.filter((name) => !modelTools?.add?.includes(name));

  if (!added.length) return;

  agent.modelTools = {
    ...(modelTools?.remove ? { remove: [...modelTools.remove] } : {}),
    add: [...(modelTools?.add ?? []), ...added],
  };
};
