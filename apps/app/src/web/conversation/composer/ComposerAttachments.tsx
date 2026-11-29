import type { FC, ReactNode } from 'react';

import { FileAttachments } from '~/web/shared/attachments/FileAttachments';
import type { FileChip } from '~/web/shared/attachments/FileAttachments';
import { ImageAttachments } from '~/web/shared/attachments/ImageAttachments';
import { removeUpload } from '~/web/shared/attachments/uploads';

import { fileChip } from './useComposerAttachments';
import type { ComposerFiles, ComposerImages } from './useComposerAttachments';

type ComposerAttachmentsProps = {
  images?: ComposerImages;
  files?: ComposerFiles;
  uploading: FileChip[];
  children?: ReactNode;
};

export const ComposerAttachments: FC<ComposerAttachmentsProps> = ({
  images,
  files,
  uploading,
  children,
}) => (
  <>
    {images && (
      <ImageAttachments
        images={images.value}
        onRemove={(index) =>
          images.onChange(images.value.filter((_image, position) => position !== index))
        }
      />
    )}
    {files && (
      <FileAttachments
        files={[...files.value.map(fileChip), ...uploading]}
        onRemove={(key) => {
          const removed = files.value.find((file) => fileChip(file).key === key);

          if (!removed) return;

          removeUpload(removed.id);
          files.onChange((current) => current.filter((file) => file !== removed));
        }}
      />
    )}
    {children}
  </>
);
