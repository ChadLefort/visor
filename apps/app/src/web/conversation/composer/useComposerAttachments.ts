import { formatSize, MAX_UPLOADS } from '@visor/shared/composer/uploads';
import type { UploadedFile } from '@visor/shared/composer/uploads';
import { IMAGE_TYPES, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { useState } from 'react';
import type { Dispatch, DragEvent, SetStateAction } from 'react';

import type { FileChip } from '~/web/shared/attachments/FileAttachments';
import { droppedFiles, readImage } from '~/web/shared/attachments/images';
import { uploadFile } from '~/web/shared/attachments/uploads';

export type ComposerImages = {
  value: ImageAttachment[];
  onChange: Dispatch<SetStateAction<ImageAttachment[]>>;
};

export type ComposerFiles = {
  value: UploadedFile[];
  onChange: Dispatch<SetStateAction<UploadedFile[]>>;
};

// Pictures go with the message for Visor to see; other files are saved for it to read from disk.
const splitFiles = (list: File[], images?: ComposerImages, files?: ComposerFiles) => {
  const picture = (file: File) => Boolean(images) && IMAGE_TYPES.some((type) => type === file.type);

  return {
    pictures: list.filter(picture),
    others: files ? list.filter((file) => !picture(file)) : [],
  };
};

const useImageAttach = (images: ComposerImages | undefined, fail: (message: string) => void) => {
  return async (files: File[]) => {
    if (!images || !files.length) return;

    const room = MAX_IMAGES - images.value.length;

    if (room <= 0) {
      fail(`Attach up to ${MAX_IMAGES} images.`);

      return;
    }

    try {
      const read = await Promise.all(files.slice(0, room).map(readImage));

      // Another attach may have finished during the reads, so this adds to the latest list.
      images.onChange((current) => [...current, ...read].slice(0, MAX_IMAGES));

      if (files.length > room) fail(`Attach up to ${MAX_IMAGES} images.`);
    } catch (error) {
      fail(error instanceof Error ? error.message : 'The image could not be attached.');
    }
  };
};

// A saved file keeps the key its chip had while uploading, so the chip doesn't mount again.
const chipKeys = new WeakMap<UploadedFile, string>();

const useFileUpload = (files: ComposerFiles | undefined, fail: (message: string) => void) => {
  const [uploading, setUploading] = useState<FileChip[]>([]);

  const upload = async (file: File) => {
    const key = crypto.randomUUID();

    setUploading((current) => [...current, { key, name: file.name, size: formatSize(file.size) }]);

    await uploadFile(file)
      .then((saved) => {
        chipKeys.set(saved, key);
        files?.onChange((current) => [...current, saved]);
      })
      .catch((error: unknown) =>
        fail(error instanceof Error ? error.message : `${file.name} could not be attached.`),
      )
      .finally(() => setUploading((current) => current.filter((chip) => chip.key !== key)));
  };

  const attach = async (list: File[]) => {
    if (!files || !list.length) return;

    const room = MAX_UPLOADS - files.value.length - uploading.length;

    if (list.length > room) fail(`Attach up to ${MAX_UPLOADS} files.`);

    await Promise.all(list.slice(0, Math.max(room, 0)).map(upload));
  };

  return { uploading, attach };
};

export const useComposerAttachments = (images?: ComposerImages, files?: ComposerFiles) => {
  const [error, setError] = useState<string>();
  const attachImages = useImageAttach(images, setError);
  const upload = useFileUpload(files, setError);

  const attach = (list: File[]) => {
    const { pictures, others } = splitFiles(list, images, files);

    if (!pictures.length && !others.length) return false;

    setError(undefined);
    void attachImages(pictures);
    void upload.attach(others);

    return true;
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if ((images || files) && event.dataTransfer.types.includes('Files')) event.preventDefault();
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (attach(droppedFiles(event.dataTransfer.files))) event.preventDefault();
  };

  const onPaste = (event: ClipboardEvent) => {
    const pasted = event.clipboardData ? droppedFiles(event.clipboardData.items) : [];

    if (!attach(pasted)) return;

    if (!event.clipboardData?.getData('text/plain')) event.preventDefault();
  };

  return { error, attach, uploading: upload.uploading, onDragOver, onDrop, onPaste };
};

export const fileChip = (file: UploadedFile): FileChip => ({
  key: chipKeys.get(file) ?? file.id,
  id: file.id,
  name: file.name,
  size: formatSize(file.size),
});
