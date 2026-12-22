import { FRAME_PHOTO_FOCUS, framePhotoCovers } from '@visor/frame-shared/wire/frame';

export type Size = { width: number; height: number };

export type Focus = readonly [number, number];

export const fitFor = (photo: Size, box: Size, mode: 'fit' | 'fill') =>
  mode === 'fill' || framePhotoCovers(photo, box) ? 'cover' : 'contain';

const sidePosition = (scaled: number, box: number, focus: number) => {
  const overflow = scaled - box;

  if (overflow < 0.5) return 50;

  const shift = Math.min(Math.max(focus * scaled - box / 2, 0), overflow);

  return Math.round((shift / overflow) * 1000) / 10;
};

export const coverPosition = (photo: Size, box: Size, focus: Focus = FRAME_PHOTO_FOCUS) => {
  const scale = Math.max(box.width / photo.width, box.height / photo.height) || 1;

  return {
    x: sidePosition(photo.width * scale, box.width, focus[0]),
    y: sidePosition(photo.height * scale, box.height, focus[1]),
  };
};
