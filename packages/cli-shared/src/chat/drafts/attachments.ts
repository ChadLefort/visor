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

type AttachmentKind = Attachment['kind'];

export type WaitingAttachment = {
  kind: 'waiting';
  becomes: AttachmentKind;
  id: string;
  name?: string;
};

export type DraftAttachment = Attachment | WaitingAttachment;

export const NO_ATTACHMENTS: readonly Attachment[] = [];

export const imagesOf = (attachments: readonly DraftAttachment[]) =>
  attachments.filter((each) => each.kind === 'image');

export const filesOf = (attachments: readonly DraftAttachment[]) =>
  attachments.filter((each) => each.kind === 'file');

export const readyOf = (attachments: readonly DraftAttachment[]) =>
  attachments.filter((each) => each.kind !== 'waiting');

export const attachmentKind = (attachment: DraftAttachment) =>
  attachment.kind === 'waiting' ? attachment.becomes : attachment.kind;

const allOfKind = (attachments: readonly DraftAttachment[], kind: AttachmentKind) =>
  attachments.filter((each) => attachmentKind(each) === kind);

export const joinAttachments = (...lists: readonly (readonly DraftAttachment[])[]) => {
  const all = lists.flat();

  return [...allOfKind(all, 'image'), ...allOfKind(all, 'file')];
};

const LIMITS = {
  image: { most: MAX_IMAGES, problem: IMAGE_PROBLEMS.count },
  file: { most: MAX_UPLOADS, problem: TOO_MANY_UPLOADS },
} as const;

export const attachmentRoom = (attachments: readonly DraftAttachment[], kind: AttachmentKind) => {
  const { most, problem } = LIMITS[kind];

  return { left: most - allOfKind(attachments, kind).length, problem };
};

export const attachmentProblem = (attachments: readonly DraftAttachment[]) =>
  [attachmentRoom(attachments, 'image'), attachmentRoom(attachments, 'file')].find(
    ({ left }) => left < 0,
  )?.problem;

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

export const attachmentNames = (attachments: readonly DraftAttachment[]) => {
  const images = imagesOf(attachments).length;

  return [
    ...(images ? [imageCount(images)] : []),
    ...filesOf(attachments).map(({ name }) => name),
  ].join(' · ');
};
