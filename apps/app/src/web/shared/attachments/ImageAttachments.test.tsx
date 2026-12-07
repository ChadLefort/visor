/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { MessageImage } from '@visor/shared/images/attachments';
import { renderComponent } from '@visor/testing/render.fixture';

import { ImageGallery } from './ImageAttachments';

it('renders image references at their reserved size and keeps inline base64 images working', async () => {
  const images: MessageImage[] = [
    {
      mimeType: 'image/png',
      url: '/api/tickets/PROJ-1/images/10/0',
      width: 1200,
      height: 1800,
    },
    {
      mimeType: 'image/jpeg',
      url: '/api/tickets/PROJ-1/images/10/1',
      width: 200,
      height: 100,
    },
    {
      mimeType: 'image/png',
      data: 'iVBORw0KGgo=',
    },
  ];

  const { user } = renderComponent(<ImageGallery images={images} label="Attachments" />);

  const rendered = screen.getAllByRole('img');

  expect(rendered).toHaveLength(3);

  const portrait = rendered[0];
  const small = rendered[1];
  const inline = rendered[2];

  expect(portrait?.getAttribute('src')).toBe('/api/tickets/PROJ-1/images/10/0');
  expect(portrait?.getAttribute('width')).toBe('1200');
  expect(portrait?.getAttribute('height')).toBe('1800');
  expect(portrait?.style.aspectRatio).toBe('1200 / 1800');
  expect(Number.parseFloat(portrait?.style.width ?? '0')).toBeCloseTo((1200 * 280) / 1800, 1);

  expect(small?.getAttribute('src')).toBe('/api/tickets/PROJ-1/images/10/1');
  expect(small?.getAttribute('width')).toBe('200');
  expect(small?.getAttribute('height')).toBe('100');
  expect(small?.style.width).toBe('200px');
  expect(small?.style.aspectRatio).toBe('200 / 100');

  expect(inline?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
  expect(inline?.getAttribute('width')).toBeNull();
  expect(inline?.getAttribute('height')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Open image 1 full size' }));

  const dialog = screen.getByRole('dialog', { name: 'Image #1' });
  const preview = dialog.querySelector('img');

  expect(preview?.getAttribute('src')).toBe('/api/tickets/PROJ-1/images/10/0');
  expect(preview?.getAttribute('width')).toBe('1200');
  expect(preview?.getAttribute('height')).toBe('1800');
});
