import { defineDoc } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { WorkflowMode } from '@visor/shared/workflow/workflow-policy';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';

export type TicketGrant = {
  vm: string;
  project: string;
  repository?: string;
  workflow?: string;
  mode: WorkflowMode;
  approved?: string;
  pushHold?: NonNullable<Ticket['pushHold']>;
  releasedHold?: NonNullable<Ticket['pushHold']> & { requestId: string };
  behind?: true;
  branches: { name: string; tip: string; pull?: string }[];
};

type Grants = Record<string, TicketGrant>;

const TicketGrantDoc = defineDoc<{ grants: Grants }>({
  kind: 'durable.vm-ticket-grants',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ grants: {} }),
});

export const createTicketGrants = ({ harness, root, context }: FeatureContext) => {
  const all = async (): Promise<Readonly<Grants>> =>
    (await harness().snapshot(TicketGrantDoc, root().id, context))?.grants ?? {};

  const commit = (change: (grants: Grants) => void) =>
    root().commit(async (tx) => change((await tx.doc(TicketGrantDoc, root().id)).grants), context);

  return {
    all,
    give: (key: string, grant: TicketGrant) =>
      commit((grants) => {
        grants[key] = grant;
      }),
    change: (key: string, change: (grant: TicketGrant) => void) =>
      commit((grants) => {
        const grant = grants[key];

        if (grant) change(grant);
      }),
    forget: async (keys: readonly string[]) => {
      const known = await all();

      if (!keys.some((key) => Object.hasOwn(known, key))) return;

      await commit((grants) => {
        for (const key of keys) delete grants[key];
      });
    },
  };
};

export type TicketGrants = ReturnType<typeof createTicketGrants>;
