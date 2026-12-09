import { expect, test } from 'bun:test';

import {
  agentImagePath,
  IMAGE_REFS_HEADER,
  IMAGE_REFS_VALUE,
  ImageAttachmentSchema,
  imageUrl,
  isImageReference,
  MessageImagesSchema,
  ticketImagePath,
  wantsImageRefs,
} from './attachments';

const INLINE = { mimeType: 'image/png' as const, data: 'iVBORw0KGgo=' };

const REF = {
  mimeType: 'image/png' as const,
  url: '/api/tickets/PROJ-1/images/42/0',
  width: 640,
  height: 480,
};

const accepts = (image: object) => MessageImagesSchema.safeParse([image]).success;

test('message image accepts either inline base64 or a ticket image reference and rejects mixed shapes', () => {
  expect(accepts(INLINE)).toBe(true);
  expect(accepts(REF)).toBe(true);
  expect(ImageAttachmentSchema.safeParse(REF).success).toBe(false);
  expect(accepts({ ...REF, data: INLINE.data })).toBe(false);
  expect(accepts({ ...REF, width: 0 })).toBe(false);
  expect(accepts({ ...REF, height: 1.5 })).toBe(false);
  expect(accepts({ ...REF, url: 'https://evil.example/api/tickets/PROJ-1/images/1/0' })).toBe(
    false,
  );
  expect(accepts({ ...REF, url: '/api/tickets/PROJ-1/images/1/0?x=1' })).toBe(false);
  expect(accepts({ ...REF, url: '/api/tickets/PROJ-1/agents/42/images/1/0' })).toBe(true);
  expect(accepts({ ...REF, url: '/api/tickets/PROJ-1/agents/../images/1/0' })).toBe(false);
  expect(accepts({ ...REF, url: '/api/tickets/PROJ-1/agents/bad/images/1/0' })).toBe(false);
});

test('helpers build ticket image paths, resolve URLs, and parse the opt-in header', () => {
  expect(ticketImagePath('PROJ-1', 42, 0)).toBe('/api/tickets/PROJ-1/images/42/0');
  expect(agentImagePath('PROJ-1', '42', 7, 1)).toBe('/api/tickets/PROJ-1/agents/42/images/7/1');
  expect(isImageReference(INLINE)).toBe(false);
  expect(isImageReference(REF)).toBe(true);
  expect(imageUrl(INLINE)).toBe('data:image/png;base64,iVBORw0KGgo=');
  expect(imageUrl(REF)).toBe(REF.url);

  expect(wantsImageRefs(new Headers())).toBe(false);
  expect(wantsImageRefs(new Headers({ [IMAGE_REFS_HEADER]: 'inline' }))).toBe(false);
  expect(wantsImageRefs(new Headers({ [IMAGE_REFS_HEADER]: IMAGE_REFS_VALUE }))).toBe(true);
  expect(wantsImageRefs(new Headers({ 'x-visor-images': ' refs ' }))).toBe(true);
});
