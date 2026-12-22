import * as z from 'zod/mini';

import { ticketPath } from '../chats/ticket-path';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export const MAX_IMAGES = 6;
export const MAX_IMAGE_LENGTH = 2_000_000;
// Models refuse bigger images once a conversation holds many of them.
export const CHAT_IMAGE_SIDE = 2000;
/** Request bodies that may carry images get this limit instead of the usual 64 KB. */
export const MAX_IMAGE_BODY_BYTES = MAX_IMAGES * MAX_IMAGE_LENGTH + 100_000;

export const IMAGE_REFS_HEADER = 'X-Visor-Images';
export const IMAGE_REFS_VALUE = 'refs';
export const IMAGE_REFS_HEADERS = { [IMAGE_REFS_HEADER]: IMAGE_REFS_VALUE } as const;

export const wantsImageRefs = (headers: Headers) =>
  headers.get(IMAGE_REFS_HEADER)?.trim() === IMAGE_REFS_VALUE;

export const ticketImagePath = (key: string, entryId: number | string, index: number) =>
  `${ticketPath(key)}/images/${entryId}/${index}`;

export const agentImagePath = (
  key: string,
  agentId: string,
  entryId: number | string,
  index: number,
) => `${ticketPath(key)}/agents/${encodeURIComponent(agentId)}/images/${entryId}/${index}`;

const TICKET_IMAGE_PATH = /^\/api\/tickets\/[^/?#]+(?:\/agents\/\d{1,20})?\/images\/\d+\/\d+$/;

export const ImageAttachmentSchema = z.strictObject({
  mimeType: z.enum(IMAGE_TYPES),
  data: z
    .string()
    .check(z.minLength(1), z.maxLength(MAX_IMAGE_LENGTH), z.regex(/^[A-Za-z0-9+/]+={0,2}$/)),
});

export type ImageAttachment = z.infer<typeof ImageAttachmentSchema>;

export const ATTACHED_IMAGE_SIDE = 1600;
export const ATTACHED_IMAGE_QUALITY = 0.86;

export const IMAGE_PROBLEMS = {
  type: 'Attach a PNG, JPEG, WebP or GIF image.',
  size: 'The image is too large to attach.',
  count: `Attach up to ${MAX_IMAGES} images.`,
} as const;

type PickedImage = {
  mimeType: ImageAttachment['mimeType'];
  width: number;
  height: number;
  bytes: number;
};

export const attachesAsItIs = ({ mimeType, width, height, bytes }: PickedImage) =>
  mimeType === 'image/gif' ||
  (Math.max(width, height) <= ATTACHED_IMAGE_SIDE && bytes < MAX_IMAGE_LENGTH * 0.7);

export const ImageAttachmentsSchema = z.array(ImageAttachmentSchema).check(z.maxLength(MAX_IMAGES));

const ImageReferenceSchema = z.strictObject({
  mimeType: z.enum(IMAGE_TYPES),
  url: z.string().check(z.regex(TICKET_IMAGE_PATH)),
  width: z.int().check(z.gt(0)),
  height: z.int().check(z.gt(0)),
});

export type ImageReference = z.infer<typeof ImageReferenceSchema>;

const MessageImageSchema = z.union([ImageAttachmentSchema, ImageReferenceSchema]);

export type MessageImage = z.infer<typeof MessageImageSchema>;

export const MessageImagesSchema = z.array(MessageImageSchema).check(z.maxLength(MAX_IMAGES));

export const isImageReference = (image: MessageImage): image is ImageReference => 'url' in image;

export const imageUrl = (image: MessageImage) =>
  isImageReference(image) ? image.url : `data:${image.mimeType};base64,${image.data}`;
