import {
  FRAME_PHOTO_ORDERS,
  FRAME_RECENT_PHOTOS,
  FRAME_RECENT_PHOTOS_NAME,
} from '@visor/shared/frame/frame';
import type {
  FramePhotoChoice,
  FramePhotoChoices,
  FramePhotoOrder,
  FramePhotoSource,
} from '@visor/shared/frame/frame';
import { useEffect, useRef, useState } from 'react';

import { store, useFrame } from '../data/store';
import { choosePhotos, photoChoices } from './api';
import { Toggle } from './Toggle';

const counted = new Intl.NumberFormat();

const photoCount = (count: number) => (count === 1 ? '1 photo' : `${counted.format(count)} photos`);

const same = (a: FramePhotoSource | undefined, b: FramePhotoSource) =>
  a?.kind === b.kind && (a.kind === 'recent' || (b.kind === 'album' && a.id === b.id));

const Sources = ({
  choices,
  onChoose,
}: {
  choices: FramePhotoChoices;
  onChoose: (choice: FramePhotoChoice) => void;
}) => {
  const sources = [
    {
      key: 'recent',
      name: FRAME_RECENT_PHOTOS_NAME,
      note: `Your last ${FRAME_RECENT_PHOTOS}`,
      source: { kind: 'recent' } as const,
    },
    ...choices.albums.map((album) => ({
      key: `album:${album.id}`,
      name: album.name,
      note: photoCount(album.count),
      source: { kind: 'album', id: album.id } as const,
    })),
  ];

  return (
    <div role="radiogroup" aria-label="Show photos from" className="quick-sources">
      {sources.map(({ key, name, note, source }) => {
        const on = same(choices.source, source);

        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            className={on ? 'quick-source is-on' : 'quick-source'}
            onClick={() => {
              if (!on) onChoose({ source });
            }}
          >
            <span className="quick-source-name">{name}</span>
            <span className="quick-source-note">{note}</span>
          </button>
        );
      })}
    </div>
  );
};

const Order = ({
  order,
  onChoose,
}: {
  order: FramePhotoOrder;
  onChoose: (choice: FramePhotoChoice) => void;
}) => (
  <div role="radiogroup" aria-label="Order" className="segments quick-order">
    {FRAME_PHOTO_ORDERS.map(({ id, label }) => (
      <button
        key={id}
        type="button"
        role="radio"
        aria-checked={order === id}
        className={order === id ? 'segment is-on' : 'segment'}
        onClick={() => {
          if (order !== id) onChoose({ order: id });
        }}
      >
        {label}
      </button>
    ))}
  </div>
);

const Pause = () => {
  const paused = useFrame('paused') === true;

  return (
    <span className="quick-pause">
      <Toggle on={paused} label="Pause slideshow" onToggle={() => store.set('paused', !paused)} />
    </span>
  );
};

const useChoices = () => {
  const [choices, setChoices] = useState<FramePhotoChoices | 'failed'>();
  const posting = useRef(0);
  const refused = useRef(false);

  const load = () =>
    photoChoices().then(
      (loaded) => {
        if (posting.current === 0) setChoices(loaded);
      },
      () => {
        if (posting.current === 0) setChoices('failed');
      },
    );

  useEffect(() => {
    let live = true;

    photoChoices().then(
      (loaded) => {
        if (live) setChoices(loaded);
      },
      () => {
        if (live) setChoices('failed');
      },
    );

    return () => {
      live = false;
    };
  }, []);

  const choose = (choice: FramePhotoChoice) => {
    if (typeof choices !== 'object') return;

    setChoices({ ...choices, ...choice });
    posting.current += 1;
    void choosePhotos(choice).then((ok) => {
      posting.current -= 1;

      if (!ok) refused.current = true;

      if (posting.current > 0 || !refused.current) return;

      refused.current = false;
      void load();
    });
  };

  return { choices, choose };
};

const SourceList = ({
  choices,
  onChoose,
}: {
  choices: FramePhotoChoices | 'failed' | undefined;
  onChoose: (choice: FramePhotoChoice) => void;
}) => {
  if (choices === 'failed') {
    return (
      <p className="quick-message">Couldn’t reach Visor for the albums. Try again in a moment.</p>
    );
  }

  if (!choices) return <div className="quick-sources" />;

  return choices.connected ? (
    <Sources choices={choices} onChoose={onChoose} />
  ) : (
    <p className="quick-message">Connect Immich in Visor’s Connectors to choose its photos here.</p>
  );
};

export const PhotoChoices = () => {
  const { choices, choose } = useChoices();

  return (
    <>
      <SourceList choices={choices} onChoose={choose} />
      <div className="quick-photo-row">
        {typeof choices === 'object' && choices.connected && (
          <Order order={choices.order} onChoose={choose} />
        )}
        <Pause />
      </div>
    </>
  );
};
