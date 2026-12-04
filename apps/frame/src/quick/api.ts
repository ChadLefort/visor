import { framePath, FramePhotoChoicesSchema } from '@visor/shared/frame/frame';
import type { FrameBrightness, FramePhotoChoice } from '@visor/shared/frame/frame';

import { FrameRequestError, request, sendJson } from '../data/api';
import { showNotice, store as frameStore } from '../data/store';
import type { FrameStore } from '../data/store';

/**
 * Sets every frame's brightness. It applies here at once, and when Visor doesn't take it goes back
 * to what Visor last streamed, with a notice; the stream's `brightness` event follows on every frame.
 */
export const changeBrightness = async (next: FrameBrightness, store: FrameStore = frameStore) => {
  store.set('brightness', next);

  try {
    await sendJson(framePath('brightness'), next);
  } catch {
    store.set('brightness', store.get('streamedBrightness'));
    showNotice("Couldn't change the brightness. It stays as it was.", store);
  }
};

export const photoChoices = async () => {
  const response = await request(framePath('photoSource'));

  const parsed = FramePhotoChoicesSchema.safeParse(await response.json().catch(() => undefined));

  if (!parsed.success) throw new FrameRequestError(response.status);

  return parsed.data;
};

export const choosePhotos = async (choice: FramePhotoChoice, store: FrameStore = frameStore) => {
  try {
    await sendJson(framePath('photoSource'), choice);

    return true;
  } catch {
    showNotice("Couldn't change the photos. They stay as they were.", store);

    return false;
  }
};
