import { getLogger } from '@logtape/logtape';
import type { PushCleared, PushDismissed } from '@visor/shared/notifications/push';

import { MAX_NOTICES } from './config';
import { clearPhones } from './phones';
import { save } from './state';
import type { PushState } from './state';

const logger = getLogger(['visor', 'push', 'clearing']);

const selfOf = ({ options }: PushState) => options.link.self() ?? '';

type NoticeRef = PushCleared['notices'][number];

const localId = (state: PushState, { origin, tag }: NoticeRef) =>
  origin === selfOf(state) ? tag : `${origin} ${tag}`;

const LINKED_ID = /^(\S+) ([\s\S]+)$/;

const refOf = async (state: PushState, id: string): Promise<NoticeRef> => {
  const [, origin, tag] = LINKED_ID.exec(id) ?? [];
  const linked = (await state.options.instances()).some((instance) => instance.url === origin);

  return origin && tag && linked ? { origin, tag } : { origin: selfOf(state), tag: id };
};

const CLEARED_KEEP_MS = 24 * 60 * 60_000;

const remember = async (state: PushState, ids: string[], now: number) => {
  const gone = new Set(ids);

  await save(state, {
    ...state.config,
    noticesShown: state.config.noticesShown.filter((id) => !gone.has(id)),
    noticesCleared: [
      ...state.config.noticesCleared.filter(
        (item) => !gone.has(item.id) && now - item.at <= CLEARED_KEEP_MS,
      ),
      ...ids.map((id) => ({ id, at: now })),
    ].slice(-MAX_NOTICES),
  });
};

export const cleared = (state: PushState) =>
  state.config.noticesCleared.flatMap(({ id, at }) =>
    Date.now() - at <= CLEARED_KEEP_MS ? [id] : [],
  );

export const showing = async (state: PushState, tags: string[]) => {
  const fresh = tags.filter((tag) => !state.config.noticesShown.includes(tag));

  if (!fresh.length) return;

  await save(state, {
    ...state.config,
    noticesShown: [...state.config.noticesShown, ...fresh].slice(-MAX_NOTICES),
  });
};

type ClearedBy = { instance?: string; device?: string };

export const clear = async (state: PushState, notices: NoticeRef[], by: ClearedBy = {}) => {
  if (!notices.length) return;

  const ids = notices.map((notice) => localId(state, notice));

  await remember(state, ids, Date.now());

  for (const listener of state.listeners) listener.withdraw(ids);

  void state.options.link.clearElsewhere({ notices }, by.instance);
  void clearPhones(state, ids, by.device);
  logger.info('{count} notifications were cleared.', { count: ids.length, ...by });
};

export const clearStale = (state: PushState, live: ReadonlySet<string>) => {
  const self = selfOf(state);

  return clear(
    state,
    state.config.noticesShown.flatMap((tag) => (live.has(tag) ? [] : [{ origin: self, tag }])),
  );
};

export const dismissed = async (state: PushState, { ids, device }: PushDismissed) =>
  clear(state, await Promise.all(ids.map((id) => refOf(state, id))), device ? { device } : {});
