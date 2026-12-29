import type { FeatureContext } from '~/server/runtime/feature-context';

import { ClearedNoticesDoc } from './cleared';
import type { DismissalStore } from './dismissal-sync';

export const noticeDismissals = ({ harness, root, context }: FeatureContext): DismissalStore => ({
  read: async () => (await harness().snapshot(ClearedNoticesDoc, root().id, context)) ?? {},
  update: (change) => {
    const conversation = root();

    return conversation.commit(
      async (tx) => change(await tx.doc(ClearedNoticesDoc, conversation.id)),
      context,
    );
  },
});
