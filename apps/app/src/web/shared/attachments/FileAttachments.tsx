import { Button, IconButton, Modal } from '@visor/ui/controls';
import { ExternalLink, File, LoaderCircle, X } from 'lucide-react';
import type { FC } from 'react';
import { Dialog, DialogTrigger, Heading, ModalOverlay } from 'react-aria-components';

import { uploadPath } from './uploads';
import './assets/image-attachments.css';
import './assets/file-attachments.css';

/** A chip's file: uploaded, with its id, or still on its way. */
export type FileChip = { key: string; name: string; size: string; id?: string };

// What plays in the app's own player rather than a page of its own.
const VIDEO = /\.(?:mov|mp4|m4v|webm)$/i;
const AUDIO = /\.(?:mp3|m4a|aac|wav|ogg|opus|flac)$/i;

const FileView: FC<{ file: FileChip & { id: string } }> = ({ file }) => {
  const src = uploadPath(file.id);

  if (VIDEO.test(file.name))
    return (
      // oxlint-disable-next-line jsx-a11y/media-has-caption -- The owner's own clips have no captions to give.
      <video src={src} title={file.name} controls playsInline preload="metadata" />
    );

  if (AUDIO.test(file.name))
    return (
      // oxlint-disable-next-line jsx-a11y/media-has-caption -- The owner's own clips have no captions to give.
      <audio src={src} title={file.name} controls preload="metadata" />
    );

  return (
    // oxlint-disable-next-line react-doctor/iframe-missing-sandbox -- A sandbox blocks the browser's PDF viewer; uploads are the owner's own files.
    <iframe src={src} title={file.name} />
  );
};

// Pressing a file shows it in the app, since a new window would replace the desktop app's view.
const FilePreview: FC<{ file: FileChip & { id: string } }> = ({ file }) => (
  <DialogTrigger>
    <Button className="image-chip-open file-chip-open" aria-label={`Preview ${file.name}`}>
      <File size={16} aria-hidden="true" />
      <span>{file.name}</span>
      <span className="file-chip-size">{file.size}</span>
    </Button>
    <ModalOverlay className="image-preview-overlay dialog-overlay" isDismissable>
      <Modal className="image-preview dialog-modal file-preview">
        <Dialog className="image-preview-dialog">
          <header>
            <Heading slot="title">{file.name}</Heading>
            <span className="file-preview-actions">
              <a
                className="icon-button"
                href={uploadPath(file.id)}
                target="_blank"
                rel="noreferrer"
                aria-label="Open in a new tab"
              >
                <ExternalLink size={18} />
              </a>
              <Button className="icon-button" slot="close" aria-label="Close preview">
                <X size={18} />
              </Button>
            </span>
          </header>
          <FileView file={file} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  </DialogTrigger>
);

type FileAttachmentsProps = { files: FileChip[]; onRemove?: (key: string) => void };

// Files waiting to be sent, or sent with a message, as chips with their name and size.
export const FileAttachments: FC<FileAttachmentsProps> = ({ files, onRemove }) => {
  if (!files.length) return null;

  return (
    <ul className="image-chips" aria-label="Attached files">
      {files.map((file) => (
        <li key={file.key} className="image-chip">
          {file.id ? (
            <FilePreview file={{ ...file, id: file.id }} />
          ) : (
            <span className="image-chip-open file-chip-open" aria-busy="true">
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
              <span>{file.name}</span>
            </span>
          )}
          {/* One still on its way can't be taken off yet; it would land anyway. */}
          {onRemove && file.id && (
            <IconButton
              className="image-chip-remove"
              label={`Remove ${file.name}`}
              onPress={() => onRemove(file.key)}
            >
              <X size={14} />
            </IconButton>
          )}
        </li>
      ))}
    </ul>
  );
};
