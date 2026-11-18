// Jira Cloud's ADF media node names a Media Services file, a UUID its REST API never ties to an
// attachment, and carries the file's name as `attrs.alt`. The issue's `attachment` field lists
// each file's numeric id, name and type, so an image is the one attachment its name matches.
import { RASTER_IMAGE_TYPES } from './images/local-images';
import { list, type Raw, text } from './json-shape';

export const JIRA_ATTACHMENT_ID = /^\d{1,20}$/;

const PATH = /^\/api\/jira\/attachments\/(\d{1,20})$/;

/** Where the backend serves an attachment's image. */
export const jiraAttachmentPath = (id: string) => `/api/jira/attachments/${id}`;

/** The attachment an image address names, when it's the backend's own. */
export const jiraAttachmentId = (src: string) => PATH.exec(src)?.[1];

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
