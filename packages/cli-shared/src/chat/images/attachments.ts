import { icons } from '@visor/cli-shared/theme/icons';
import {
  formatSize,
  MAX_UPLOADS,
  TOO_MANY_UPLOADS,
  UploadedFileSchema,
} from '@visor/shared/composer/uploads';
import {
  IMAGE_PROBLEMS,
  ImageAttachmentSchema,
  isImageReference,
  MAX_IMAGES,
} from '@visor/shared/images/attachments';
import type { MessageImage } from '@visor/shared/images/attachments';
import * as z from 'zod/mini';

const DraftImageSchema = z.object({
  kind: z.literal('image'),
  id: z.string(),
  name: z.optional(z.string()),
  image: ImageAttachmentSchema,
});

const DraftFileSchema = z.extend(UploadedFileSchema, { kind: z.literal('file') });

export const AttachmentSchema = z.discriminatedUnion('kind', [DraftImageSchema, DraftFileSchema]);

export type Attachment = z.infer<typeof AttachmentSchema>;

export const NO_ATTACHMENTS: readonly Attachment[] = [];

export const imagesOf = (attachments: readonly Attachment[]) =>
  attachments.filter((each) => each.kind === 'image');

export const filesOf = (attachments: readonly Attachment[]) =>
  attachments.filter((each) => each.kind === 'file');

export const joinAttachments = (...lists: readonly (readonly Attachment[])[]) => {
  const all = lists.flat();

  return [...imagesOf(all), ...filesOf(all)];
};

export const attachmentProblem = (attachments: readonly Attachment[]) => {
  if (imagesOf(attachments).length > MAX_IMAGES) return IMAGE_PROBLEMS.count;

  return filesOf(attachments).length > MAX_UPLOADS ? TOO_MANY_UPLOADS : undefined;
};

export type ShownAttachment =
  | { kind: 'image'; image: MessageImage; index: number; name?: string }
  | { kind: 'file'; id: string; name: string; size: string };

export const shownAttachment = (attachment: Attachment, index: number): ShownAttachment =>
  attachment.kind === 'image'
    ? { ...attachment, index }
    : { ...attachment, size: formatSize(attachment.size) };

const aboutImage = (image: MessageImage) => {
  const type = image.mimeType.split('/')[1]?.toUpperCase() ?? '';

  return isImageReference(image) ? `${type} · ${image.width} × ${image.height}` : type;
};

export const attachmentWords = (shown: ShownAttachment) =>
  shown.kind === 'image'
    ? {
        icon: icons.image,
        name: `Image #${shown.index + 1}`,
        about: shown.name ?? aboutImage(shown.image),
      }
    : { icon: icons.log, name: shown.name, about: shown.size };

export const imageCount = (count: number) => (count === 1 ? '1 image' : `${count} images`);

export const attachmentNames = (attachments: readonly Attachment[]) => {
  const images = imagesOf(attachments).length;

  return [
    ...(images ? [imageCount(images)] : []),
    ...filesOf(attachments).map(({ name }) => name),
  ].join(' · ');
};
