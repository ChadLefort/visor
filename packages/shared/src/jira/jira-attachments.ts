// Jira Cloud's ADF media node names a Media Services file, a UUID its REST API never ties to an
// attachment, and carries the file's name as `attrs.alt`. The issue's `attachment` field lists
// each file's numeric id, name and type, so an image is the one attachment its name matches.
import * as z from 'zod/mini';

import { RASTER_IMAGE_TYPES } from '../images/local-images';
import { lenient, looseList, LooseTextSchema, ObjectOrEmptySchema } from '../wire';

const ID = String.raw`\d{1,20}`;

export const JIRA_ATTACHMENT_ID = new RegExp(`^${ID}$`);

const ATTACHMENTS = '/jira/attachments';

export const JIRA_ATTACHMENT_ROUTE = `${ATTACHMENTS}/:id` as const;

export const jiraAttachmentPath = (id: string) => `/api${ATTACHMENTS}/${id}`;

export const JIRA_ATTACHMENT_PATH = new RegExp(`^${jiraAttachmentPath(`(${ID})`)}$`);

export const jiraAttachmentId = (src: string) => JIRA_ATTACHMENT_PATH.exec(src)?.[1];

const AttachmentsSchema = looseList(
  lenient({ id: LooseTextSchema, filename: LooseTextSchema, mimeType: LooseTextSchema }),
);

const MediaFileSchema = z.object({ type: z.literal('file'), alt: z.string() });

const MediaBlockSchema = z.object({
  content: looseList(
    z.catch(z.nullable(z.object({ type: z.literal('media'), attrs: ObjectOrEmptySchema })), null),
  ),
});

export type JiraImages = (attrs: Record<string, unknown>) => string | undefined;

export const jiraImages = (attachments: unknown): JiraImages => {
  const byName = new Map<string, string | undefined>();

  for (const { id, filename: name, mimeType } of AttachmentsSchema.parse(attachments)) {
    const raster = RASTER_IMAGE_TYPES.some((type) => type === mimeType);

    if (!name) continue;

    byName.set(name, byName.has(name) || !raster || !JIRA_ATTACHMENT_ID.test(id) ? undefined : id);
  }

  return (attrs) => {
    const file = MediaFileSchema.safeParse(attrs);
    const id = file.success ? byName.get(file.data.alt) : undefined;

    return id && jiraAttachmentPath(id);
  };
};

export const blockImage = (node: Record<string, unknown>, images: JiraImages | undefined) => {
  const media = MediaBlockSchema.parse(node).content.find((child) => child !== null);
  const src = media && images?.(media.attrs);

  return src ? { src, attrs: media.attrs } : undefined;
};
