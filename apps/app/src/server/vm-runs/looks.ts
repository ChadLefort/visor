import { stableKey } from '~/server/chats/chat-key';
import { PENDING_MARK } from '~/server/orchestration/linked-runs';
import type { LinkedRunLook } from '~/server/orchestration/linked-runs';

import type { Passed, PassedStore } from './passed';

const lastOf = ({ state, waiting, question, stage, mark }: LinkedRunLook): Passed['last'] => ({
  state,
  mark,
  ...(waiting ? { waiting } : {}),
  ...(question ? { question } : {}),
  ...(stage ? { stage } : {}),
});

const settle = (current: Passed, look: LinkedRunLook) => {
  const { unsaid } = current;

  if (current.last?.mark !== look.mark || current.last.state !== look.state) {
    current.last = lastOf(look);
  }

  if (!unsaid || look.state === 'working') return;

  if (!unsaid.seen) unsaid.seen = look.mark;
  else if (unsaid.seen !== look.mark) delete current.unsaid;
};

const said = ({ unsaid, unheard }: Passed, look: LinkedRunLook): LinkedRunLook => ({
  ...look,
  ...(unheard ? { unheard: [...unheard] } : {}),
  ...(unsaid
    ? { note: unsaid.note, mark: `${look.mark}:${stableKey('unsaid', [unsaid.id])}` }
    : {}),
});

const isTold = ({ last, unsaid }: Passed, look: LinkedRunLook) =>
  last?.mark === look.mark &&
  last.state === look.state &&
  (!unsaid || look.state === 'working' || unsaid.seen === look.mark);

export const lookWithUnsaid = async (store: PassedStore, id: string, look: LinkedRunLook) => {
  const known = await store.read(id);

  if (known && isTold(known, look)) return said(known, look);

  return store.commit((all) => {
    const current = all[id];

    if (!current) return look;

    settle(current, look);

    return said(current, look);
  });
};

export const lookWhileAway = async (
  store: PassedStore,
  id: string,
  stopped?: string,
): Promise<LinkedRunLook | undefined> => {
  const known = await store.read(id);

  if (!known) return undefined;

  const last = known.last ?? { state: 'working', mark: `${PENDING_MARK}vm` };

  if (!known.unsaid) {
    return stopped && last.state === 'working' ? { ...last, note: stopped } : undefined;
  }

  const { seen } = known.unsaid;
  const mark = last.state === 'working' ? `${last.mark}:away` : last.mark;

  if (seen && seen !== mark) return undefined;

  const look: LinkedRunLook =
    last.state === 'working' ? { state: 'waiting', waiting: 'failure', mark } : last;

  if (!seen) {
    await store.change(id, (current) => {
      if (current.unsaid) current.unsaid.seen = mark;
    });
  }

  return said(known, look);
};
