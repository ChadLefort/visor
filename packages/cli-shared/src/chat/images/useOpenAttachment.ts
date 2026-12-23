import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { openInBrowser } from '@visor/cli-shared/process/shell';
import { isImageReference } from '@visor/shared/images/attachments';
import type { MessageImage } from '@visor/shared/images/attachments';

import { uploadPath } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import type { ShownAttachment } from '../drafts/attachments';

const openImage = async (chats: ChatBackend, image: MessageImage, index: number) => {
  const bytes = isImageReference(image)
    ? await chats.bytes(image.url)
    : Uint8Array.fromBase64(image.data);

  const folder = await mkdtemp(join(tmpdir(), 'visor-image-'));
  const path = join(folder, `image-${index + 1}.${image.mimeType.split('/')[1]}`);

  await writeFile(path, bytes, { mode: 0o600 });

  if (!(await openInBrowser(path))) throw new Error('This computer could not open the image.');
};

export const useOpenAttachment = () => {
  const { chats } = useApp();
  const run = useRun();
  const browse = useBrowse();

  return (attachment: ShownAttachment) => {
    if (attachment.kind === 'file') browse(uploadPath(attachment.id));
    else run(() => openImage(chats, attachment.image, attachment.index));
  };
};
