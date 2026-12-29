import { useQuery } from '@tanstack/react-query';
import {
  FRAME_API_PATH,
  FRAME_PHOTO_FITS,
  FRAME_PHOTO_ORDERS,
  FRAME_PHOTO_SECONDS,
  FRAME_RECENT_PHOTOS,
  FRAME_RECENT_PHOTOS_NAME,
} from '@visor/frame-shared/wire/frame';
import type {
  FrameAlbum,
  FramePhotoSource,
  FrameSettingsView,
} from '@visor/frame-shared/wire/frame';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { Segmented } from '@visor/ui/controls/Segmented';
import { ImmichIcon } from '@visor/ui/marks/BrandIcons';
import { ChevronDown, ChevronRight, Image, Info, Minus, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Group,
  Label,
  ListBox,
  ListBoxItem,
  NumberField,
  Popover,
  RadioButton,
  RadioField,
  RadioGroup,
  Select,
  SelectValue,
} from 'react-aria-components';

import { connectorOptions } from '~/web/connectors/connector-hooks';
import { ConnectorDialog } from '~/web/connectors/ConnectorDialog';
import { ConnectorMark } from '~/web/connectors/ConnectorMark';
import { ConnectorProblem } from '~/web/connectors/ConnectorProblems';
import { ConnectorStatus } from '~/web/connectors/ConnectorStatus';

import { useFrameAlbums } from './frame-hooks';
import type { useFrameChange } from './frame-save';
import type { FrameLive } from './use-frame-stream';

type CardProps = {
  view: FrameSettingsView;
  live: FrameLive;
  change: ReturnType<typeof useFrameChange>;
};

const RECENT = 'recent';
const NONE = 'none';

const keyOf = (source: FramePhotoSource | undefined) =>
  !source ? NONE : source.kind === 'album' ? source.id : RECENT;

const sourceOf = (key: string): FramePhotoSource | null =>
  key === NONE ? null : key === RECENT ? { kind: 'recent' } : { kind: 'album', id: key };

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
        value={value}
        onChange={(key) => {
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

const STRIP = 24;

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
      <RadioField value="fit">
        <RadioButton className="sp-fit">
          <span className="sp-fit-art" data-fit="fit" aria-hidden="true">
            <span />
            <i />
          </span>
          <span className="sp-fit-name">{FRAME_PHOTO_FITS.fit.label}</span>
          <span className="sp-label">{FRAME_PHOTO_FITS.fit.about}</span>
        </RadioButton>
      </RadioField>
      <RadioField value="fill">
        <RadioButton className="sp-fit">
          <span className="sp-fit-art" data-fit="fill" aria-hidden="true">
            <i />
            <b />
          </span>
          <span className="sp-fit-name">{FRAME_PHOTO_FITS.fill.label}</span>
          <span className="sp-label">{FRAME_PHOTO_FITS.fill.about}</span>
        </RadioButton>
      </RadioField>
    </div>
  </RadioGroup>
);

const Seconds: FC<CardProps> = ({ view, change }) => (
  <NumberField
    className="sp-stack"
    value={view.photoSeconds}
    minValue={FRAME_PHOTO_SECONDS.min}
    maxValue={FRAME_PHOTO_SECONDS.max}
    step={5}
    formatOptions={{ style: 'unit', unit: 'second', unitDisplay: 'narrow' }}
    onChange={(seconds) => {
      if (Number.isFinite(seconds) && seconds !== view.photoSeconds) {
        change(
          { photoSeconds: Math.round(seconds) },
          `Each photo shows for ${Math.round(seconds)} s.`,
        );
      }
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

const Order: FC<CardProps> = ({ view, change }) => (
  <div className="sp-stack">
    <span className="sp-label">Order</span>
    <Segmented
      className="frame-segmented-inline"
      aria-label="Order"
      options={FRAME_PHOTO_ORDERS}
      value={view.photoOrder}
      onChange={(photoOrder) =>
        change(
          { photoOrder },
          `Photos show ${FRAME_PHOTO_ORDERS.find((order) => order.id === photoOrder)?.label.toLowerCase()}.`,
        )
      }
    />
  </div>
);

type ImmichProps = { onOpen: () => void };

const ImmichButton: FC<ImmichProps> = ({ onOpen }) => {
  const connection = useQuery(connectorOptions('immich')).data?.connection;

  return (
    <Button className="filter-chip sp-immich" onPress={onOpen}>
      <ImmichIcon size={16} colored />
      Immich
      {connection && <ConnectorStatus connection={connection} short />}
      <ChevronRight size={14} aria-hidden="true" />
    </Button>
  );
};

const ConnectImmich: FC<ImmichProps> = ({ onOpen }) => (
  <div className="sp-connect">
    <ConnectorMark connector="immich" />
    <strong>Show your photos while it's idle</strong>
    <p className="sp-text">Connect Immich, then pick an album or your recent photos.</p>
    <Button className="button button-primary" onPress={onOpen}>
      Connect Immich
    </Button>
  </div>
);

const PhotoSettings: FC<CardProps & ImmichProps> = ({ onOpen, ...props }) => {
  const { view, live } = props;
  const albums = useFrameAlbums();

  return (
    <>
      {albums.error && (
        <ConnectorProblem onFix={onOpen}>{errorText(albums.error)}</ConnectorProblem>
      )}
      <Source {...props} albums={albums.data?.albums ?? []} />
      {view.immich.searchRefused && (
        <p className="sp-hint">
          <Info size={16} aria-hidden="true" />
          To show photos, give Visor's Immich key asset.read.
        </p>
      )}
      {Boolean(live.photos?.photos.length) && (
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
        <Order {...props} />
        <Seconds {...props} />
      </div>
      <Fit {...props} />
      {view.immich.facesRefused && (
        <p className="sp-hint">
          <Info size={16} aria-hidden="true" />
          To crop around faces, give Visor's Immich key face.read.
        </p>
      )}
    </>
  );
};

export const PhotosCard: FC<CardProps> = (props) => {
  const { configured } = props.view.immich;
  const title = useId();
  const [open, setOpen] = useState(false);
  const openImmich = () => setOpen(true);

  return (
    <section className="sp-card" aria-labelledby={title} data-setting-id="frame.photos">
      <header className="sp-row">
        <h2 id={title} className="sp-h2">
          <Image size={20} aria-hidden="true" />
          Photos
        </h2>
        {configured && <ImmichButton onOpen={openImmich} />}
      </header>
      {configured ? (
        <PhotoSettings {...props} onOpen={openImmich} />
      ) : (
        <ConnectImmich onOpen={openImmich} />
      )}
      {open && <ConnectorDialog connector="immich" onClose={() => setOpen(false)} />}
    </section>
  );
};
