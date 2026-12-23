import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_COMMANDS_PATH, GUEST_SPLIT_RUNS_PATH } from '~/server/vm-visors/guest-route';
import { post } from '~/server/vm-visors/start-post';

import { isSameOwed } from './passed';
import type { Owed, Passed, PassedStore } from './passed';
import { refusalOf, unlessRefused } from './refusals';
import { standInFor } from './stand-in';

const tellVm = (guest: Guest, { vm, caller: asker, kind, request }: Passed, owed: Owed) => {
  const { origin, caller } = standInFor(vm, asker, request.origin);

  return kind === 'run'
    ? post(guest, GUEST_SPLIT_RUNS_PATH, {
        caller,
        request: { origin, run: request.run, ...(request.chat ? { chat: true } : {}), ...owed },
      })
    : post(guest, GUEST_COMMANDS_PATH, {
        caller,
        request: { origin, exec: request.exec, action: 'stop' },
      });
};

type Telling = { owed: Owed; answer: Promise<unknown>; answered: boolean };

export const createOwedSender = (store: PassedStore) => {
  const told = new Map<string, Telling>();
  const asking = new Map<string, number>();

  const forget = (id: string, telling: Telling) => {
    if (told.get(id) === telling) told.delete(id);
  };

  const tell = (id: string, guest: Guest, passed: Passed, owed: Owed) => {
    const current = told.get(id);

    if (current && isSameOwed(current.owed, owed)) return current.answer;

    const telling: Telling = { owed, answer: tellVm(guest, passed, owed), answered: false };

    const settled = () => {
      telling.answered = true;

      if (!asking.has(id)) forget(id, telling);
    };

    told.set(id, telling);
    telling.answer.then(settled, (error: unknown) => {
      if (refusalOf(error)) settled();
      else forget(id, telling);
    });

    return telling.answer;
  };

  const leave = (id: string) => {
    const left = (asking.get(id) ?? 1) - 1;
    const telling = told.get(id);

    if (left) {
      asking.set(id, left);

      return;
    }

    asking.delete(id);

    if (telling?.answered) forget(id, telling);
  };

  const hand = async (id: string, guest: Guest, passed: Passed, owed: Owed) => {
    await unlessRefused(tell(id, guest, passed, owed));
    await store.settleOwed(id, owed);
  };

  return {
    hand,
    ask: async (id: string, passed: Passed, owed: Owed, reach: () => Promise<Guest>) => {
      asking.set(id, (asking.get(id) ?? 0) + 1);

      try {
        return await tell(id, await reach(), passed, owed);
      } finally {
        leave(id);
      }
    },
    send: async (id: string, reach: () => Promise<Guest>) => {
      const guest = await unlessRefused(reach());
      const passed = await store.read(id);

      if (!passed?.owed) return;

      if (guest) await hand(id, guest, passed, passed.owed);
      else await store.settleOwed(id, passed.owed);
    },
  };
};

export type OwedSender = ReturnType<typeof createOwedSender>;
