import {
  type FrameCallResult,
  FrameCallResultSchema,
  type FrameHomeCall,
  framePath,
} from '@visor/shared/frame';

import { FrameRequestError, post } from './api';
import { type FrameStore, showNotice, store as frameStore } from './store';
import { visit } from './visits';

const callHome = async (call: FrameHomeCall): Promise<FrameCallResult> => {
  const response = await post(framePath('homeCall'), call);
  const result = FrameCallResultSchema.safeParse(await response.json().catch(() => undefined));

  if (!result.success) throw new FrameRequestError(response.status);

  return result.data;
};

/**
 * Sends a Home Assistant call. A sensitive one answers `confirm` first, which puts the question up
 * for the owner; `confirmCall` sends it again with the token on yes. Answers whether the call went
 * through or is waiting on the owner, false when it failed, after saying so.
 */
export const runHomeCall = async (
  call: FrameHomeCall,
  name: string,
  store: FrameStore = frameStore,
) => {
  const sent = visit();

  try {
    const result = await callHome(call);

    if (result.status === 'confirm' && sent === visit())
      store.set('confirm', { ...result, call, name });

    return true;
  } catch {
    if (sent === visit()) showNotice(`Couldn't change ${name}. It stays as it was.`, store);

    return false;
  }
};

/** Answers the question a sensitive call raised: sends it with its token on yes, drops it on no. */
export const confirmCall = async (accept: boolean, store: FrameStore = frameStore) => {
  const pending = store.get('confirm');

  store.set('confirm', undefined);

  if (!accept || !pending) return;

  await runHomeCall({ ...pending.call, confirm: pending.confirm }, pending.name, store);
};
