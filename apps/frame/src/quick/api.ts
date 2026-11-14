import {
  type FrameBrightness,
  framePath,
  type FramePhotoChoice,
  FramePhotoChoicesSchema,
} from '@visor/shared/frame';

import { FrameRequestError, post, request } from '../data/api';
import { type FrameStore, showNotice, store as frameStore } from '../data/store';

/**
 * Sets every frame's brightness. It applies here at once, and when Visor doesn't take it goes back
 * to what Visor last streamed, with a notice; the stream's `brightness` event follows on every frame.
 */
export const changeBrightness = async (next: FrameBrightness, store: FrameStore = frameStore) => {
  store.set('brightness', next);

  try {
    await post(framePath('brightness'), next);
  } catch {
    store.set('brightness', store.get('streamedBrightness'));
    showNotice("Couldn't change the brightness. It stays as it was.", store);
  }
};

/** What the quick controls offer for photos: Immich's albums, and the source and order now. */
export const photoChoices = async () => {
  const response = await request(framePath('photoSource'));

  const parsed = FramePhotoChoicesSchema.safeParse(await response.json().catch(() => undefined));

  if (!parsed.success) throw new FrameRequestError(response.status);

  return parsed.data;
};

/** Shows photos from another source or in another order, answering whether Visor took it. */
export const choosePhotos = async (choice: FramePhotoChoice, store: FrameStore = frameStore) => {
  try {
    await post(framePath('photoSource'), choice);

    return true;
  } catch {
    showNotice("Couldn't change the photos. They stay as they were.", store);

    return false;
  }
};
