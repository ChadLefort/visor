import { imageUrl, isImageReference } from '@visor/shared/images/attachments';
import type { ImageAttachment, MessageImage } from '@visor/shared/images/attachments';
import { Button, IconButton, Modal } from '@visor/ui/controls/controls';
import { Check, Copy, X } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Dialog, DialogTrigger, Heading, ModalOverlay } from 'react-aria-components';
import './assets/image-attachments.css';

type ImagePreviewProps = {
  image: MessageImage;
  index: number;
  label: string;
  className: string;
  children: ReactNode;
};

const GALLERY_MAX_HEIGHT = 280;

const imageBlob = async (image: MessageImage) => {
  if (isImageReference(image)) {
    const response = await fetch(image.url, { credentials: 'same-origin' });

    if (!response.ok) throw new Error('Image unavailable.');

    return response.blob();
  }

  return new Blob([Uint8Array.from(atob(image.data), (char) => char.charCodeAt(0))], {
    type: image.mimeType,
  });
};

// Clipboards take PNG, so an image of another type is drawn to a canvas first.
const pngBlob = async (image: MessageImage) => {
  const blob = await imageBlob(image);

  if (blob.type === 'image/png') return blob;

  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);

  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();

  return canvas.convertToBlob({ type: 'image/png' });
};

const CopyImageButton: FC<{ image: MessageImage }> = ({ image }) => {
  const [result, setResult] = useState<'copied' | 'failed'>();

  const copy = () => {
    // Safari only lets a press write the clipboard with the item made there and then, so the
    // picture goes in as a promise that's still converting.
    void navigator.clipboard
      .write([new ClipboardItem({ 'image/png': pngBlob(image) })])
      .then(
        () => setResult('copied'),
        () => setResult('failed'),
      )
      .then(() => setTimeout(() => setResult(undefined), 1500));
  };

  return (
    <IconButton
      label={
        result === 'copied'
          ? 'Copied'
          : result === 'failed'
            ? "Couldn't copy the image"
            : 'Copy image'
      }
      onPress={copy}
    >
      {result === 'copied' ? (
        <Check size={18} aria-hidden="true" />
      ) : (
        <Copy size={18} aria-hidden="true" />
      )}
    </IconButton>
  );
};

export const ImagePreview: FC<ImagePreviewProps> = ({
  image,
  index,
  label,
  className,
  children,
}) => (
  <DialogTrigger>
    <Button className={className} aria-label={label}>
      {children}
    </Button>
    <ModalOverlay className="image-preview-overlay dialog-overlay" isDismissable>
      <Modal className="image-preview dialog-modal">
        <Dialog className="image-preview-dialog">
          <header>
            <Heading slot="title">Image #{index + 1}</Heading>
            <span className="image-preview-actions">
              <CopyImageButton image={image} />
              <Button className="icon-button" slot="close" aria-label="Close preview">
                <X size={18} />
              </Button>
            </span>
          </header>
          <img
            src={imageUrl(image)}
            alt={`Attachment ${index + 1}`}
            width={isImageReference(image) ? image.width : undefined}
            height={isImageReference(image) ? image.height : undefined}
          />
        </Dialog>
      </Modal>
    </ModalOverlay>
  </DialogTrigger>
);

// Each image keeps one key while it's attached, so removing one doesn't remount the rest.
const imageKeys = new WeakMap<ImageAttachment, string>();

const imageKey = (image: ImageAttachment) => {
  const known = imageKeys.get(image);

  if (known) return known;

  const key = crypto.randomUUID();

  imageKeys.set(image, key);

  return key;
};

type ImageAttachmentsProps = {
  images: ImageAttachment[];
  onRemove?: (index: number) => void;
  label?: string;
};

export const ImageAttachments: FC<ImageAttachmentsProps> = ({
  images,
  onRemove,
  label = 'Attached images',
}) => {
  if (!images.length) return null;

  return (
    <ul className="image-chips" aria-label={label}>
      {images.map((image, index) => (
        <li key={imageKey(image)} className="image-chip">
          <ImagePreview
            image={image}
            index={index}
            label={`Preview image ${index + 1}`}
            className="image-chip-open"
          >
            <img src={imageUrl(image)} alt="" />
            <span>Image #{index + 1}</span>
          </ImagePreview>
          {onRemove && (
            <IconButton
              className="image-chip-remove"
              label={`Remove image ${index + 1}`}
              onPress={() => onRemove(index)}
            >
              <X size={14} />
            </IconButton>
          )}
        </li>
      ))}
    </ul>
  );
};

const galleryImageSize = (image: MessageImage) => {
  if (!isImageReference(image)) return {};

  return {
    width: image.width,
    height: image.height,
    style: {
      width: Math.min(image.width, (image.width * GALLERY_MAX_HEIGHT) / image.height),
      aspectRatio: `${image.width} / ${image.height}`,
    },
  };
};

type ImageGalleryProps = { images: MessageImage[]; label: string };

export const ImageGallery: FC<ImageGalleryProps> = ({ images, label }) => {
  if (!images.length) return null;

  return (
    <ul className="image-gallery" aria-label={label}>
      {images.map((image, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Inline images have no id; position plus size is the best key available.
        <li key={isImageReference(image) ? image.url : `${index}:${image.data.length}`}>
          <ImagePreview
            image={image}
            index={index}
            label={`Open image ${index + 1} full size`}
            className="image-gallery-open"
          >
            <img
              src={imageUrl(image)}
              alt={`Attachment ${index + 1}`}
              {...galleryImageSize(image)}
            />
          </ImagePreview>
        </li>
      ))}
    </ul>
  );
};
