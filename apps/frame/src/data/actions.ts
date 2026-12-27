import { FrameCallResultSchema, framePath } from '@visor/frame-shared/wire/frame';
import type { FrameHomeCall } from '@visor/frame-shared/wire/frame';

import { FRAME_COPY } from '../ui/copy';
import { jsonBody, requestJson } from './api';
import { showNotice, store } from './store';
import { visit } from './visits';

const callHome = (call: FrameHomeCall) =>
  requestJson(framePath('homeCall'), FrameCallResultSchema, jsonBody(call));

export const runHomeCall = async (call: FrameHomeCall, name: string) => {
  const sent = visit();

  try {
    const result = await callHome(call);

    if (result.status === 'confirm' && sent === visit()) {
      store.set('confirm', { ...result, call, name });
    }

    return true;
  } catch {
    if (sent === visit()) showNotice(FRAME_COPY.changeFailed(name));

    return false;
  }
};

export const confirmCall = async (accept: boolean) => {
  const pending = store.get('confirm');

  store.set('confirm', undefined);

  if (!accept || !pending) return;

  await runHomeCall({ ...pending.call, confirm: pending.confirm }, pending.name);
};
