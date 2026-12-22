import { framePath, FramePhotoChoicesSchema } from '@visor/frame-shared/wire/frame';
import type { FrameBrightness, FramePhotoChoice } from '@visor/frame-shared/wire/frame';

import { requestJson, sendJson } from '../data/api';
import { showNotice, store } from '../data/store';
import { FRAME_COPY } from '../ui/copy';

/**
 * Sets every frame's brightness. It applies here at once, and when Visor doesn't take it goes back
 * to what Visor last streamed, with a notice; the stream's `brightness` event follows on every frame.
 */
export const changeBrightness = async (next: FrameBrightness) => {
  store.set('brightness', next);

  try {
    await sendJson(framePath('brightness'), next);
  } catch {
    store.set('brightness', store.get('streamedBrightness'));
    showNotice(FRAME_COPY.brightnessFailed);
  }
};

export const photoChoices = () => requestJson(framePath('photoSource'), FramePhotoChoicesSchema);

export const choosePhotos = async (choice: FramePhotoChoice) => {
  try {
    await sendJson(framePath('photoSource'), choice);

    return true;
  } catch {
    showNotice(FRAME_COPY.photosFailed);

    return false;
  }
};
