import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';

import type { ImageAttachment } from '@visor/shared/images/attachments';
import { createRoot } from 'react-dom/client';

import { ImageGallery } from './ImageAttachments';

// A PNG and a JPEG of the same 40 by 30 picture, so copying shows a JPEG becomes a PNG.
const picture = async (type: 'image/png' | 'image/jpeg'): Promise<ImageAttachment> => {
  const canvas = new OffscreenCanvas(40, 30);
  const context = canvas.getContext('2d');

  if (context) {
    context.fillStyle = '#3cb8a2';
    context.fillRect(0, 0, 40, 30);
  }

  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type })).arrayBuffer());

  return { mimeType: type, data: btoa(String.fromCharCode(...bytes)) };
};

const images = await Promise.all([picture('image/png'), picture('image/jpeg')]);
const root = document.getElementById('root');

if (root) createRoot(root).render(<ImageGallery images={images} label="Attachments" />);
