import * as z from 'zod/mini';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export const MAX_IMAGES = 6;
export const MAX_IMAGE_LENGTH = 2_000_000;
/** Request bodies that may carry images get this limit instead of the usual 64 KB. */
export const MAX_IMAGE_BODY_BYTES = MAX_IMAGES * MAX_IMAGE_LENGTH + 100_000;

/** A pasted or attached image, base64 encoded without a data URL prefix. */
export const ImageAttachmentSchema = z.strictObject({
  mimeType: z.enum(IMAGE_TYPES),
  data: z
    .string()
    .check(z.minLength(1), z.maxLength(MAX_IMAGE_LENGTH), z.regex(/^[A-Za-z0-9+/]+={0,2}$/)),
});

export type ImageAttachment = z.infer<typeof ImageAttachmentSchema>;

export const ImageAttachmentsSchema = z.array(ImageAttachmentSchema).check(z.maxLength(MAX_IMAGES));

export const imageUrl = (image: ImageAttachment) => `data:${image.mimeType};base64,${image.data}`;
