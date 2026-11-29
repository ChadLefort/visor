// Jira Cloud's ADF media node names a Media Services file, a UUID its REST API never ties to an
// attachment, and carries the file's name as `attrs.alt`. The issue's `attachment` field lists
// each file's numeric id, name and type, so an image is the one attachment its name matches.
import { RASTER_IMAGE_TYPES } from './images/local-images';
import { isRecord, list, record, text } from './json-shape';
import type { Raw } from './json-shape';

const ID = String.raw`\d{1,20}`;

export const JIRA_ATTACHMENT_ID = new RegExp(`^${ID}$`);

const ATTACHMENTS = '/jira/attachments';

export const JIRA_ATTACHMENT_ROUTE = `${ATTACHMENTS}/:id` as const;

export const jiraAttachmentPath = (id: string) => `/api${ATTACHMENTS}/${id}`;

export const JIRA_ATTACHMENT_PATH = new RegExp(`^${jiraAttachmentPath(`(${ID})`)}$`);

export const jiraAttachmentId = (src: string) => JIRA_ATTACHMENT_PATH.exec(src)?.[1];

export type JiraImages = (attrs: Raw) => string | undefined;

export const jiraImages = (attachments: unknown): JiraImages => {
  const byName = new Map<string, string | undefined>();

  for (const attachment of list(attachments)) {
    const id = text(attachment.id);
    const name = text(attachment.filename);
    const raster = RASTER_IMAGE_TYPES.some((type) => type === text(attachment.mimeType));

    if (!name) continue;

    byName.set(name, byName.has(name) || !raster || !JIRA_ATTACHMENT_ID.test(id) ? undefined : id);
  }

  return (attrs) => {
    const id = attrs.type === 'file' ? byName.get(text(attrs.alt)) : undefined;

    return id && jiraAttachmentPath(id);
  };
};

export const blockImage = (node: Raw, images: JiraImages | undefined) => {
  const media = Array.isArray(node.content)
    ? node.content.filter(isRecord).find((child) => child.type === 'media')
    : undefined;

  const attrs = record(media?.attrs);
  const src = media && images?.(attrs);

  return src ? { src, attrs } : undefined;
};
