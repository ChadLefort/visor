import type { ImageProcessor } from '@earendil-works/pi-durable/tools';

import { memoPromise } from '~/server/cache/promises';

// oxlint-disable-next-line visor/comments -- pi-durable starts a worker thread with its own pi-images instance for each processor, so every image in the app shares this one
const processor = memoPromise(() =>
  import('@earendil-works/pi-durable/images/pi-images/node').then((images) =>
    images.createNodePiImages(),
  ),
);

export const imageProcessor: ImageProcessor = {
  prepare: async (bytes, mimeType, limits) => (await processor()).prepare(bytes, mimeType, limits),
};
