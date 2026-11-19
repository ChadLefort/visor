import { type ImageAttachment, imageUrl } from '@visor/shared/images/attachments';
import { Button, IconButton, Modal } from '@visor/ui/controls';
import { Check, Copy, X } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { Dialog, DialogTrigger, Heading, ModalOverlay } from 'react-aria-components';
import './assets/image-attachments.css';

type ImagePreviewProps = {
  image: ImageAttachment;
  index: number;
  label: string;
  className: string;
  children: ReactNode;
};

// Clipboards take PNG, so an image of another type is drawn to a canvas first.
const pngBlob = async (image: ImageAttachment) => {
  const blob = new Blob([Uint8Array.from(atob(image.data), (char) => char.charCodeAt(0))], {
    type: image.mimeType,
  });

  if (blob.type === 'image/png') return blob;

  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);

  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();

  return canvas.convertToBlob({ type: 'image/png' });
};

const CopyImageButton: FC<{ image: ImageAttachment }> = ({ image }) => {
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

// Pressing an image opens it full size.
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
          <img src={imageUrl(image)} alt={`Attachment ${index + 1}`} />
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

// Images waiting to be sent show as [Image #1] chips.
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

type ImageGalleryProps = { images: ImageAttachment[]; label: string };

// Images in the conversation render inline as thumbnails.
export const ImageGallery: FC<ImageGalleryProps> = ({ images, label }) => {
  if (!images.length) return null;

  return (
    <ul className="image-gallery" aria-label={label}>
      {images.map((image, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Images have no id; position plus size is the best key available.
        <li key={`${index}:${image.data.length}`}>
          <ImagePreview
            image={image}
            index={index}
            label={`Open image ${index + 1} full size`}
            className="image-gallery-open"
          >
            <img src={imageUrl(image)} alt={`Attachment ${index + 1}`} />
          </ImagePreview>
        </li>
      ))}
    </ul>
  );
};
