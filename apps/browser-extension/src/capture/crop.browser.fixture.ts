import type { BrowserPick } from '@visor/shared/browser/browser-pick';

import { chromeFixture } from '../testing/chrome.fixture';
import { createCapture } from './screenshot';

const imageFixture = async (width: number, height: number) => {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');

  if (!context) throw new Error('Fixture context missing');

  const data = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.data.set([x, y, x + y, 255], (y * width + x) * 4);
  }

  context.putImageData(data, 0, 0);

  const blob = await canvas.convertToBlob({ type: 'image/png' });

  return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
};

const captureFixture = async (box: BrowserPick['box'], pixels: BrowserPick['size']) => {
  const f = chromeFixture();
  const image = await imageFixture(pixels.width, pixels.height);
  const viewport = { width: 6, height: 4, scrollX: 0, scrollY: 0 };

  const element = {
    selector: 'main > button.save',
    html: '<button class="save">Save</button>',
    text: 'Save',
    styles: { color: 'rgb(0, 0, 0)' },
  };

  f.state.viewport = viewport;
  f.state.screenshotImage = image;

  const capture = createCapture(f.api);

  const pick = await capture.capture(
    {
      tabId: 1,
      sourceOrigin: 'https://source.test',
      pairingId: f.pairingId,
      receiverId: f.receiverId,
      origin: 'http://localhost:3141',
      key: 'chat:1',
      title: 'Conversation',
    },
    { assertAuthority: () => {}, selection: box ? { box, viewport, element } : undefined },
  );

  const bytes = Uint8Array.from(atob(pick.image), (character) => character.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));

  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');

    if (!context) throw new Error('Fixture context missing');

    context.drawImage(bitmap, 0, 0);

    return {
      pick,
      unchanged: pick.image === image,
      width: bitmap.width,
      height: bitmap.height,
      pixels: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data],
    };
  } finally {
    bitmap.close();
  }
};

self.onmessage = async (
  event: MessageEvent<{ box?: BrowserPick['box']; pixels: BrowserPick['size'] }>,
) => {
  try {
    self.postMessage({ ok: true, ...(await captureFixture(event.data.box, event.data.pixels)) });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : 'Fixture failed',
    });
  }
};
