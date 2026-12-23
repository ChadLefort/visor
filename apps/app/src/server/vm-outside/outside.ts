import { apiPath } from '@visor/shared/api/api-paths';
import type { LinkedVm, LinkView } from '@visor/shared/link/link';
import { listedVms, vmHere } from '@visor/shared/link/vm-address';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { answerCall } from './calls';
import type { Call, CallsOptions } from './calls';
import { createInward } from './inward';
import type { InwardOptions } from './inward';
import { placeOf } from './places';
import type { Place } from './places';
import type { OutsideRecords } from './records';
import { createSendLimit } from './sends';
import { createOutsideSide } from './side';
import { createOwnerWords } from './words';

type OutsideOptions = Pick<CallsOptions, 'tickets' | 'holds' | 'ask'> &
  Pick<InwardOptions, 'passing' | 'fetchBundle' | 'nameOf'> & {
    records: OutsideRecords;
    view: () => LinkView;
    listed: () => readonly LinkedVm[];
    cronsVm: string;
  };

const SentSchema = z.object({ requestId: z.string() });

export const createOutside = (options: OutsideOptions) => {
  const { records, view, listed, cronsVm } = options;
  const words = createOwnerWords();

  const offered = (vm: string): readonly Place[] => {
    const { forVms } = view();

    if (!forVms || vm === cronsVm) return [];

    const own = vmHere({ folder: vm, name: '' }).url;

    return (forVms[vm] ?? forVms[NEW_VM] ?? []).filter(({ url }) => url !== own);
  };

  const asking = (vm: string) =>
    listed().find(({ folder }) => folder === vm) ??
    listedVms([vm])[0] ?? { folder: vm, name: 'VM' };

  const calls = { ...options, offered, asking, words, limit: createSendLimit() };
  const inward = createInward({ ...options, asking });

  return {
    ...inward,
    answer: (vm: string, call: Call) => answerCall(calls, vm, call),
    placesFor: (vm: string): Place[] =>
      offered(vm).map(({ url, name }) => ({ url: placeOf(vm, url), name })),
    ready: records.ready,
    forget: records.forget,
    side: (vm: string) => createOutsideSide({ ...options, offered }, vm),
    heard: words.heard,
    heardIn: async (request: Request, key: string) => {
      if (request.method !== 'POST') return;

      if (new URL(request.url).pathname !== apiPath('sendMessage', { key })) return;

      const sent = SentSchema.safeParse(
        await request
          .clone()
          .json()
          .catch(() => undefined),
      ).data;

      if (sent) words.heard(key, sent.requestId);
    },
  };
};

export type OutsideWork = ReturnType<typeof createOutside>;
