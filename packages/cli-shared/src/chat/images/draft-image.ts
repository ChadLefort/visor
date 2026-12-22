import { ImageAttachmentSchema } from '@visor/shared/images/attachments';
import * as z from 'zod/mini';

export const DraftImageSchema = z.object({
  id: z.string(),
  name: z.optional(z.string()),
  image: ImageAttachmentSchema,
});

export type DraftImage = z.infer<typeof DraftImageSchema>;

export const imageName = (index: number) => `Image #${index + 1}`;

export const withoutLast = (images: readonly DraftImage[]) => images.slice(0, -1);

export const imageCount = (count: number) => (count === 1 ? '1 image' : `${count} images`);
