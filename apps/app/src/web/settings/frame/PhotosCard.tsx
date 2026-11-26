import {
  FRAME_API_PATH,
  FRAME_PHOTO_ORDERS,
  FRAME_PHOTO_SECONDS,
  FRAME_RECENT_PHOTOS,
  FRAME_RECENT_PHOTOS_NAME,
  type FrameAlbum,
  type FramePhotoSource,
  type FrameSettingsView,
} from '@visor/shared/frame';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ChevronDown, Image, Info, Minus, Plus } from 'lucide-react';
import { type FC, useId } from 'react';
import {
  Button,
  Group,
  Label,
  ListBox,
  ListBoxItem,
  NumberField,
  Popover,
  Radio,
  RadioGroup,
  Select,
  SelectValue,
} from 'react-aria-components';

import { useFrameAlbums } from './frame-hooks';
import type { useFrameChange } from './frame-save';
import { Segmented } from './Segmented';
import type { FrameLive } from './use-frame-stream';

type CardProps = {
  view: FrameSettingsView;
  live: FrameLive;
  change: ReturnType<typeof useFrameChange>;
};

// The menu's keys: Recent photos, no photos, or an album by its id, which is a UUID.
const RECENT = 'recent';
const NONE = 'none';

const keyOf = (source: FramePhotoSource | undefined) =>
  !source ? NONE : source.kind === 'album' ? source.id : RECENT;

const sourceOf = (key: string): FramePhotoSource | null =>
  key === NONE ? null : key === RECENT ? { kind: 'recent' } : { kind: 'album', id: key };

// Recent photos first, then the albums. The saved album stays a choice while the list loads, or if
// Immich no longer has it.
const Source: FC<CardProps & { albums: FrameAlbum[] }> = ({ view, change, albums }) => {
  const value = keyOf(view.immich.source);
  const album = albums.find((item) => item.id === value);

  const choices = [
    { id: RECENT, label: FRAME_RECENT_PHOTOS_NAME },
    ...albums.map((item) => ({ id: item.id, label: item.name })),
    ...(value !== NONE && value !== RECENT && !album ? [{ id: value, label: 'Saved album' }] : []),
    { id: NONE, label: 'No photos' },
  ];

  const note =
    value === RECENT ? `Your last ${FRAME_RECENT_PHOTOS}` : album && `${album.count} photos`;

  return (
    <div className="sp-row">
      <Select
        className="sp-select"
        aria-label="Show photos from"
        selectedKey={value}
        onSelectionChange={(key) => {
          const id = String(key);
          const name = choices.find((choice) => choice.id === id)?.label;

          change(
            { source: sourceOf(id) },
            id === NONE ? 'The frame shows no photos.' : `The frame shows ${name ?? 'the album'}.`,
          );
        }}
      >
        <Button className="sp-field sp-select-button">
          <SelectValue />
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <Popover className="popover">
          <ListBox items={choices}>
            {(choice) => <ListBoxItem id={choice.id}>{choice.label}</ListBoxItem>}
          </ListBox>
        </Popover>
      </Select>
      {note && <span className="sp-label">{note}</span>}
    </div>
  );
};

// Enough thumbnails to fill the widest card.
const STRIP = 24;

// Whole photo on the theme's background, or filling the screen around the faces.
const Fit: FC<CardProps> = ({ view, change }) => (
  <RadioGroup
    className="sp-stack"
    value={view.layout.photoFit}
    onChange={(fit) => {
      const photoFit = fit === 'fill' ? 'fill' : 'fit';

      change(
        { layout: { ...view.layout, photoFit } },
        photoFit === 'fill' ? 'Photos fill the screen.' : 'Photos show whole.',
      );
    }}
  >
    <Label className="sp-label">Fit</Label>
    <div className="sp-fits">
      <Radio value="fit" className="sp-fit">
        <span className="sp-fit-art" data-fit="fit" aria-hidden="true">
          <span />
          <i />
        </span>
        <span className="sp-fit-name">Whole photo</span>
        <span className="sp-label">Shows all of it, on the theme's background.</span>
      </Radio>
      <Radio value="fill" className="sp-fit">
        <span className="sp-fit-art" data-fit="fill" aria-hidden="true">
          <i />
          <b />
        </span>
        <span className="sp-fit-name">Fill the screen</span>
        <span className="sp-label">Crops around faces Immich found, or keeps the top.</span>
      </Radio>
    </div>
  </RadioGroup>
);

// How long each photo stays, a step at a time.
const Seconds: FC<CardProps> = ({ view, change }) => (
  <NumberField
    className="sp-stack"
    value={view.photoSeconds}
    minValue={FRAME_PHOTO_SECONDS.min}
    maxValue={FRAME_PHOTO_SECONDS.max}
    step={5}
    formatOptions={{ style: 'unit', unit: 'second', unitDisplay: 'narrow' }}
    onChange={(seconds) => {
      if (Number.isFinite(seconds) && seconds !== view.photoSeconds)
        change(
          { photoSeconds: Math.round(seconds) },
          `Each photo shows for ${Math.round(seconds)} s.`,
        );
    }}
  >
    <Label className="sp-label">Each photo</Label>
    <Group className="sp-row sp-stepper">
      <Button slot="decrement" className="button sp-icon-button" aria-label="Shorter">
        <Minus size={16} aria-hidden="true" />
      </Button>
      <Input className="sp-field sp-seconds" />
      <Button slot="increment" className="button sp-icon-button" aria-label="Longer">
        <Plus size={16} aria-hidden="true" />
      </Button>
    </Group>
  </NumberField>
);

/** Photos: Recent photos or an Immich album and a few of its photos, their order, time and fit. */
export const PhotosCard: FC<CardProps> = (props) => {
  const { view, live, change } = props;
  const title = useId();
  const albums = useFrameAlbums(view.immich.configured);

  return (
    <section className="sp-card" aria-labelledby={title} data-setting-id="frame.photos">
      <h2 id={title} className="sp-h2">
        <Image size={20} aria-hidden="true" />
        Photos
        <span className="sp-aside">From Immich</span>
      </h2>
      {!view.immich.configured && (
        <p className="sp-text">
          Connect Immich under Bot, Connectors to show your photos while the frame is idle.
        </p>
      )}
      {view.immich.configured && <Source {...props} albums={albums.data?.albums ?? []} />}
      {albums.error && <ErrorNotice>{errorText(albums.error)}</ErrorNotice>}
      {view.immich.searchRefused && (
        <p className="sp-hint">
          <Info size={16} aria-hidden="true" />
          To show photos, give Visor's Immich key asset.read.
        </p>
      )}
      {Boolean(live.photos?.photos.length) && (
        // As many as fit across the card; the rest are cut off at its edge.
        <div className="sp-strip" aria-hidden="true">
          {live.photos?.photos.slice(0, STRIP).map((photo) => (
            <img
              key={photo.id}
              className="sp-photo"
              src={`${FRAME_API_PATH}/photos/${encodeURIComponent(photo.id)}`}
              alt=""
              loading="lazy"
            />
          ))}
        </div>
      )}
      <div className="sp-row sp-wrap">
        <div className="sp-stack">
          <span className="sp-label">Order</span>
          <Segmented
            inline
            label="Order"
            options={FRAME_PHOTO_ORDERS}
            value={view.photoOrder}
            onChange={(photoOrder) =>
              change(
                { photoOrder },
                `Photos show ${FRAME_PHOTO_ORDERS.find((order) => order.id === photoOrder)?.label.toLowerCase()}.`,
              )
            }
            disabled={false}
          />
        </div>
        <Seconds {...props} />
      </div>
      <Fit {...props} />
      {view.immich.facesRefused && (
        <p className="sp-hint">
          <Info size={16} aria-hidden="true" />
          To crop around faces, give Visor's Immich key face.read.
        </p>
      )}
    </section>
  );
};
