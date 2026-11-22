// Jira Cloud's ADF media node names a Media Services file, a UUID its REST API never ties to an
// attachment, and carries the file's name as `attrs.alt`. The issue's `attachment` field lists
// each file's numeric id, name and type, so an image is the one attachment its name matches.
import { RASTER_IMAGE_TYPES } from './images/local-images';
import { isRecord, list, type Raw, record, text } from './json-shape';

const ID = String.raw`\d{1,20}`;

export const JIRA_ATTACHMENT_ID = new RegExp(`^${ID}$`);

const ATTACHMENTS = '/jira/attachments';

/** The backend's route for an attachment's image, under its `/api` base. */
export const JIRA_ATTACHMENT_ROUTE = `${ATTACHMENTS}/:id` as const;

/** Where the backend serves an attachment's image. */
export const jiraAttachmentPath = (id: string) => `/api${ATTACHMENTS}/${id}`;

/** An address of the backend's own for an attachment's image. */
export const JIRA_ATTACHMENT_PATH = new RegExp(`^${jiraAttachmentPath(`(${ID})`)}$`);

/** The attachment an image address names, when it's the backend's own. */
export const jiraAttachmentId = (src: string) => JIRA_ATTACHMENT_PATH.exec(src)?.[1];

/** The image address for a media node's attributes, when it's one of the issue's images. */
export type JiraImages = (attrs: Raw) => string | undefined;

/** The issue's raster images by file name; a name two attachments share matches neither. */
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

/** The image an ADF image block (`mediaSingle`) shows: its media node's attributes and address. */
export const blockImage = (node: Raw, images: JiraImages | undefined) => {
  const media = Array.isArray(node.content)
    ? node.content.filter(isRecord).find((child) => child.type === 'media')
    : undefined;

  const attrs = record(media?.attrs);
  const src = media && images?.(attrs);

  return src ? { src, attrs } : undefined;
};
