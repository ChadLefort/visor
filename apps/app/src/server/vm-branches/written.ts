import { defineDoc } from '@earendil-works/pi-durable';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { TicketGrants } from '~/server/vm-tickets/grants';

const KEPT = 100;

type Written = Record<string, Record<string, string[]>>;

const WrittenDoc = defineDoc<{ written: Written }>({
  kind: 'durable.vm-ticket-branches',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ written: {} }),
});

const own = <T>(record: Readonly<Record<string, T>>, key: string) =>
  Object.hasOwn(record, key) ? record[key] : undefined;

export const createWritten = (
  { harness, root, context }: FeatureContext,
  grants: Pick<TicketGrants, 'all'>,
) => ({
  branchesOf: async (key: string) => {
    const doc = await harness().snapshot(WrittenDoc, root().id, context);

    return new Map(Object.entries(own<Written[string]>(doc?.written ?? {}, key) ?? {}));
  },
  note: async (key: string, branch: string, commit: string) => {
    const granted = await grants.all();

    await root().commit(async (tx) => {
      const { written } = await tx.doc(WrittenDoc, root().id);

      for (const gone of Object.keys(written)) {
        if (!Object.hasOwn(granted, gone)) delete written[gone];
      }

      const branches = own(written, key);
      const before = (branches && own(branches, branch)) ?? [];
      const commits = [...before.filter((each) => each !== commit), commit].slice(-KEPT);

      if (branches) branches[branch] = commits;
      else written[key] = { [branch]: commits };
    }, context);
  },
});

export type WrittenBranches = ReturnType<typeof createWritten>;
