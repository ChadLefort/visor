import type { BrowserPick } from '@visor/shared/browser/browser-pick';
import { createRoot } from 'react-dom/client';

import { composePick } from './compose';

const pick = async (width: number, height: number): Promise<BrowserPick> => {
  const canvas = new OffscreenCanvas(width * 2, height * 2);
  const context = canvas.getContext('2d');

  if (context) {
    context.fillStyle = '#3cb8a2';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  let image = '';

  for (const byte of bytes) image += String.fromCharCode(byte);

  return {
    kind: 'view',
    url: 'https://example.com/',
    title: 'Example',
    image: btoa(image),
    size: { width, height },
  };
};

const composed = await Promise.all(
  [
    { name: 'Large pick', width: 2400, height: 1200 },
    { name: 'Small pick', width: 300, height: 200 },
  ].map(async ({ name, width, height }) => ({
    name,
    image: await composePick(await pick(width, height), []),
  })),
);

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    composed.map(({ name, image }) => (
      <img key={name} alt={name} src={`data:${image.mimeType};base64,${image.data}`} />
    )),
  );
}
