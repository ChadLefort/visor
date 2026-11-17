import {
  type ConversationId,
  defineDoc,
  type JsonObject,
  type Tx,
} from '@earendil-works/pi-durable';

import type { FeatureContext } from '@/server/runtime/feature-context';

import { LATEST_DOC_OPTIONS } from './document-options';

// Pi Durable doesn't export the type of a document open in a transaction.
type Resolved<P> = P extends Promise<infer V> ? V : never;

/**
 * A document on the profile's root conversation that keeps only its latest state, like one of the
 * owner's settings. `watch` hears each change `write` saves, so every write goes through it.
 */
export const ownerDoc = <T extends JsonObject>(kind: string, initial: () => T) => {
  const Doc = defineDoc<T>({ kind, version: 1, ...LATEST_DOC_OPTIONS, initial });
  const watchers = new Map<ConversationId, Set<() => void>>();
  const draft = (tx: Tx, id: ConversationId) => tx.doc(Doc, id);

  return {
    Doc,
    read: ({ harness, root, context }: FeatureContext) =>
      harness().snapshot(Doc, root().id, context),
    /** Changes the document in one transaction and answers with what `change` returns. */
    write: async <R>(
      { root, context }: FeatureContext,
      change: (doc: Resolved<ReturnType<typeof draft>>) => R,
    ) => {
      const conversation = root();

      const result = await conversation.commit(
        async (tx) => change(await draft(tx, conversation.id)),
        context,
      );

      for (const changed of watchers.get(conversation.id) ?? []) changed();

      return result;
    },
    /** Calls `changed` after each saved change. Returns what stops watching. */
    watch: ({ root }: FeatureContext, changed: () => void) => {
      const id = root().id;
      const listeners = watchers.get(id) ?? new Set();

      watchers.set(id, listeners.add(changed));

      return () => {
        listeners.delete(changed);

        if (!listeners.size) watchers.delete(id);
      };
    },
  };
};
