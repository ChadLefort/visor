import { activeDismissals, NeedDismissalsRequestSchema } from '@visor/shared/needs-you-dismissals';
import { parseRequest } from '@visor/shared/responses';

import type { FeatureContext } from '~/server/runtime/feature-context';

import { ClearedNoticesDoc } from './cleared';
import type { DismissalStore } from './dismissal-sync';

export const readNeedDismissals = async (
  { harness, root, context }: FeatureContext,
  now = Date.now(),
) =>
  activeDismissals((await harness().snapshot(ClearedNoticesDoc, root().id, context))?.needs, now);

export const parseNeedDismissals = (input: unknown) =>
  parseRequest(NeedDismissalsRequestSchema, input, 'Provide the Needs you rows to change.');

/** Where this instance keeps its Needs you dismissals: the notices document. */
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
