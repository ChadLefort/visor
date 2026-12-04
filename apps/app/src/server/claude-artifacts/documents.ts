import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import type { Message } from '@visor/shared/types';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

const ClaudeArtifactsDoc = defineDoc<{ items: ClaudeArtifact[] }>({
  kind: 'durable.claude-artifacts',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ items: [] }),
});

export const readClaudeArtifacts = async (tx: Tx, id: ConversationId): Promise<ClaudeArtifact[]> =>
  (await tx.doc(ClaudeArtifactsDoc, id)).items.map((item) => ({ ...item }));

export const recordClaudeArtifact = async (
  tx: Tx,
  owner: ConversationId,
  artifact: ClaudeArtifact,
) => {
  const doc = await tx.doc(ClaudeArtifactsDoc, owner);

  doc.items = [artifact, ...doc.items.filter((item) => item.id !== artifact.id)];
};

export const mergeClaudeArtifacts = (
  stored: readonly ClaudeArtifact[],
  messages: readonly Message[],
): ClaudeArtifact[] => {
  const seen = new Set(stored.map(({ id }) => id));
  const merged = stored.map((item) => ({ ...item }));

  for (const message of messages) {
    for (const item of message.artifacts ?? []) {
      if (seen.has(item.id)) continue;

      seen.add(item.id);
      merged.push(item);
    }
  }

  return merged;
};
