import {
  FRAME_PHOTO_ORDERS,
  FRAME_RECENT_PHOTOS,
  FRAME_RECENT_PHOTOS_NAME,
  type FramePhotoChoice,
  type FramePhotoChoices,
  type FramePhotoOrder,
  type FramePhotoSource,
} from '@visor/shared/frame';
import { useEffect, useRef, useState } from 'react';

import { store, useFrame } from '../data/store';
import { choosePhotos, photoChoices } from './api';
import * as look from './look';
import { Toggle } from './Toggle';

const counted = new Intl.NumberFormat();

const photoCount = (count: number) => (count === 1 ? '1 photo' : `${counted.format(count)} photos`);

const same = (a: FramePhotoSource | undefined, b: FramePhotoSource) =>
  a?.kind === b.kind && (a.kind === 'recent' || (b.kind === 'album' && a.id === b.id));

/**
 * Recent photos, then Immich's albums with their counts, the one showing marked, in a list that
 * scrolls however many albums there are.
 */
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
    <div role="radiogroup" aria-label="Show photos from" style={look.SOURCES}>
      {sources.map(({ key, name, note, source }) => {
        const on = same(choices.source, source);

        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            style={look.source(on)}
            onClick={() => {
              if (!on) onChoose({ source });
            }}
          >
            <span style={look.SOURCE_NAME}>{name}</span>
            <span style={look.SOURCE_NOTE}>{note}</span>
          </button>
        );
      })}
    </div>
  );
};

/** The order as the header's tabs look: the album's own, shuffled, or at random. */
const Order = ({
  order,
  onChoose,
}: {
  order: FramePhotoOrder;
  onChoose: (choice: FramePhotoChoice) => void;
}) => (
  <div role="radiogroup" aria-label="Order" className="segments">
    {FRAME_PHOTO_ORDERS.map(({ id, label }) => (
      <button
        key={id}
        type="button"
        role="radio"
        aria-checked={order === id}
        className={order === id ? 'segment is-on' : 'segment'}
        style={look.ORDER}
        onClick={() => {
          if (order !== id) onChoose({ order: id });
        }}
      >
        {label}
      </button>
    ))}
  </div>
);

/** Pauses this frame's slideshow on the photo it shows, remembered across its reloads. */
const Pause = () => {
  const paused = useFrame('paused') === true;

  return (
    <span style={look.PAUSE}>
      <Toggle on={paused} label="Pause slideshow" onToggle={() => store.set('paused', !paused)} />
    </span>
  );
};

/**
 * Visor's photo choices once they come, held here so a pick shows at once. Once Visor refuses one,
 * they're read again when no other pick is on its way, rather than guessing what to go back to.
 */
const useChoices = () => {
  const [choices, setChoices] = useState<FramePhotoChoices | 'failed'>();
  const posting = useRef(0);
  const refused = useRef(false);

  const load = () =>
    photoChoices().then(
      (loaded) => {
        // A pick made since this read wins; its own answer reads again if it's refused too.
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

/** Where the photos come from: the list once it's in, or why there's none. */
const SourceList = ({
  choices,
  onChoose,
}: {
  choices: FramePhotoChoices | 'failed' | undefined;
  onChoose: (choice: FramePhotoChoice) => void;
}) => {
  if (choices === 'failed')
    return <p style={look.MESSAGE}>Couldn’t reach Visor for the albums. Try again in a moment.</p>;

  if (!choices) return <div style={look.SOURCES} />;

  return choices.connected ? (
    <Sources choices={choices} onChoose={onChoose} />
  ) : (
    <p style={look.MESSAGE}>Connect Immich in Visor’s Connectors to choose its photos here.</p>
  );
};

/**
 * The photos' column: where they come from and in what order, which every frame follows, and this
 * frame's pause. Without Immich it says where to connect it.
 */
export const PhotoChoices = () => {
  const { choices, choose } = useChoices();

  return (
    <>
      <SourceList choices={choices} onChoose={choose} />
      <div style={look.PHOTO_ROW}>
        {typeof choices === 'object' && choices.connected && (
          <Order order={choices.order} onChoose={choose} />
        )}
        <Pause />
      </div>
    </>
  );
};
