import { AgentDoc, type ConversationId, defineDoc, type Tx } from '@earendil-works/pi-durable';
import { accessLabel, type Mode, pickAccessMode } from '@visor/antigravity/modes';
import type { Access } from '@visor/shared/agent-access';
import { ANTIGRAVITY } from '@visor/shared/agent-turn';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

/** The permission mode a chat chose for Antigravity; none leaves it the most permissive on offer. */
export const AccessDoc = defineDoc<{ mode?: string }>({
  kind: 'durable.antigravity-access',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

/** What a chat's picker shows: the modes Antigravity last offered and the one it runs on. */
export const readAccess = async (
  tx: Tx,
  id: ConversationId,
  offered: readonly Mode[] | undefined,
): Promise<Access | undefined> => {
  if (!offered?.length) return undefined;

  const { mode } = await tx.doc(AccessDoc, id);

  return {
    current: pickAccessMode(offered, mode) ?? offered[0]?.id ?? '',
    choices: offered.map((item) => ({ id: item.id, label: accessLabel(item) })),
  };
};

/** Chooses a mode Antigravity offered; anything else is left as it was. */
export const chooseAccess = async (
  tx: Tx,
  id: ConversationId,
  offered: readonly Mode[] | undefined,
  mode: string,
) => {
  if (offered?.some((item) => item.id === mode)) (await tx.doc(AccessDoc, id)).mode = mode;
};

/**
 * Offers the Antigravity turn to a chat from its next request on, while its model is Antigravity's,
 * the way `tool_search` loads a tool: the provider asks for it in place of a reply.
 */
export const offerTurn = async (tx: Tx, id: ConversationId, provider: string) => {
  const agent = await tx.doc(AgentDoc, id);
  const name = TOOL_NAMES.antigravity;
  const { modelTools } = agent;
  const on = provider === ANTIGRAVITY;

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
