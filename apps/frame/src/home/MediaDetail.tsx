import type { FrameEntity } from '@visor/shared/frame';
import type { FrameMediaQueue } from '@visor/shared/frame-devices';
import { useEffect, useState } from 'react';

import { fetchMediaQueue, mediaArtUrl } from '../data/details-api';
import { useFrame } from '../data/store';
import { Icon } from '../ui/Icon';
import { DetailHeader } from './DetailHeader';
import { canDo, groupCall, mediaLine, mediaPosition, nextRepeat, playOn, trackTime } from './media';
import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';
import { useThrottled } from './useThrottled';

import './sensor-speaker.css';

type Send = ReturnType<typeof useHomeCall>['send'];

/** How far along a horizontal bar a finger at `x` is, as a share of it. */
const shareAt = (bar: HTMLElement, x: number) => {
  const { left, width } = bar.getBoundingClientRect();

  return Math.min(1, Math.max(0, (x - left) / (width || 1)));
};

/**
 * A bar a finger drags along, the track's place or the volume: the fill follows at once and
 * `onRelease` takes where it was let go. The range input over it is the same control for a
 * keyboard or a screen reader.
 */
const Track = ({
  value,
  max,
  label,
  color,
  thin = false,
  onMove,
  onRelease,
}: {
  value: number;
  max: number;
  label: string;
  color: string;
  /** The track's place: a thin bar rather than the volume's wide one. */
  thin?: boolean;
  onMove?: (value: number) => void;
  /** Where it was let go; none for a bar that only shows. */
  onRelease?: (value: number) => void;
}) => {
  const share = max ? Math.min(1, value / max) : 0;
  const at = (bar: HTMLElement, x: number) => Math.round(shareAt(bar, x) * max);

  return (
    <div
      className="light-track media-track"
      onPointerDown={(event) => {
        if (!onRelease) return;

        event.currentTarget.setPointerCapture(event.pointerId);
        onMove?.(at(event.currentTarget, event.clientX));
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          onMove?.(at(event.currentTarget, event.clientX));
      }}
      onPointerUp={(event) => onRelease?.(at(event.currentTarget, event.clientX))}
      // A drag the system took over ends where the bar shows it.
      onPointerCancel={() => onRelease?.(Math.round(value))}
    >
      <span className={thin ? 'light-track-bar is-thin' : 'light-track-bar'}>
        <span
          className="light-track-fill"
          style={{ transform: `scaleX(${share})`, background: color }}
        />
      </span>
      <input
        type="range"
        className="level-input"
        min={0}
        max={max}
        step={1}
        value={Math.round(value)}
        aria-label={label}
        disabled={!onRelease}
        onChange={(event) => onRelease?.(Number(event.currentTarget.value))}
      />
    </div>
  );
};

/** Where the track is, ticking each second while it plays, and a drag along it that seeks. */
const Progress = ({
  entity,
  state,
  send,
}: {
  entity: FrameEntity;
  state: string | undefined;
  send: Send;
}) => {
  const [now, setNow] = useState(Date.now);
  const [dragging, setDragging] = useState<number>();

  // A seek shows at once until Home Assistant reports where it went.
  const seek = useHeld<{ to: number; at: number } | undefined>(
    undefined,
    'change',
    entity.mediaPositionAt,
  );

  const playing = state === 'playing';
  const duration = entity.mediaDuration;

  // Only while it plays on screen; the frame never ticks while idle.
  useEffect(() => {
    if (!playing || duration === undefined) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [playing, duration]);

  if (duration === undefined) return null;

  const sought = seek.value;

  const position =
    dragging ??
    (sought
      ? sought.to + (playing ? (now - sought.at) / 1000 : 0)
      : mediaPosition(entity, state, now)) ??
    0;

  const go = (to: number) => {
    const settle = seek.hold({ to, at: Date.now() });

    setDragging(undefined);
    void send({ entity: entity.id, service: 'media_seek', data: { position: to } }).then(settle);
  };

  return (
    <div className="media-progress detail-section">
      <Track
        value={position}
        max={Math.floor(duration)}
        label="Position"
        color="var(--text)"
        thin
        onMove={setDragging}
        onRelease={canDo(entity, 'seek') ? go : undefined}
      />
      <div className="media-times mono lock-note">
        <span>{trackTime(position)}</span>
        <span>{trackTime(duration)}</span>
      </div>
    </div>
  );
};

/** Shuffle, previous, play or pause, next and repeat; shuffle and repeat when the speaker has them. */
const Transport = ({
  entity,
  state,
  send,
}: {
  entity: FrameEntity;
  state: string | undefined;
  send: Send;
}) => {
  const playing = state === 'playing';
  const repeat = entity.repeat ?? 'off';

  const call = (service: 'media_previous_track' | 'media_next_track') =>
    void send({ entity: entity.id, service });

  return (
    <div className="media-transport">
      {canDo(entity, 'shuffle') && (
        <button
          type="button"
          className={entity.shuffle ? 'media-mode is-on' : 'media-mode'}
          aria-label="Shuffle"
          aria-pressed={entity.shuffle ?? false}
          onClick={() =>
            void send({
              entity: entity.id,
              service: 'shuffle_set',
              data: { shuffle: !entity.shuffle },
            })
          }
        >
          <Icon name="shuffle" size={28} />
        </button>
      )}
      <button
        type="button"
        className="round"
        aria-label="Previous"
        onClick={() => call('media_previous_track')}
      >
        <Icon name="previous" size={22} />
      </button>
      <button
        type="button"
        className="step round is-primary"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() =>
          void send(
            { entity: entity.id, service: 'media_play_pause' },
            playing ? 'paused' : 'playing',
          )
        }
      >
        <Icon name={playing ? 'pause' : 'play'} size={36} />
      </button>
      <button
        type="button"
        className="round"
        aria-label="Next"
        onClick={() => call('media_next_track')}
      >
        <Icon name="next" size={22} />
      </button>
      {canDo(entity, 'repeat') && (
        <button
          type="button"
          className={repeat === 'off' ? 'media-mode' : 'media-mode is-on'}
          aria-label={`Repeat ${repeat}`}
          onClick={() =>
            void send({
              entity: entity.id,
              service: 'repeat_set',
              data: { mode: nextRepeat(repeat) },
            })
          }
        >
          <Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} size={28} />
        </button>
      )}
    </div>
  );
};

/** The volume, which moves at once and reaches Home Assistant at most four times a second. */
const Volume = ({ entity, send }: { entity: FrameEntity; send: Send }) => {
  const held = useHeld(entity.volume, 'match');
  const [dragging, setDragging] = useState<number>();

  const throttled = useThrottled((volume: number) => {
    const settle = held.hold(volume);

    void send({ entity: entity.id, service: 'volume_set', data: { volume } }).then(settle);
  });

  if (!canDo(entity, 'volume') || entity.volume === undefined) return null;

  const shown = dragging ?? held.value ?? 0;

  return (
    <div className="media-volume">
      <Icon name="volume" size={28} />
      <Track
        value={shown}
        max={100}
        label="Volume"
        color="var(--purple)"
        onMove={(volume) => {
          setDragging(volume);
          throttled.push(volume);
        }}
        onRelease={(volume) => {
          // A drag already sent where it went; a key or a tap without one sends it now.
          if (volume !== dragging) throttled.push(volume);

          throttled.flush();
          setDragging(undefined);
        }}
      />
      <span className="media-volume-value mono lock-note">{Math.round(shown)}</span>
    </div>
  );
};

/** The pinned speakers it can play on, the ones playing with it marked; a tap joins or leaves. */
const PlayOn = ({ entity, send }: { entity: FrameEntity; send: Send }) => {
  const speakers = playOn(entity, useFrame('home')?.entities ?? []);

  if (speakers.length < 2) return null;

  return (
    <section className="detail-section" aria-labelledby="media-play-on">
      <h2 id="media-play-on">Play on</h2>
      <div className="device-chips">
        {speakers.map(({ entity: speaker, on }) => (
          <button
            key={speaker.id}
            type="button"
            className={
              on
                ? 'card-action has-icon device-chip is-primary'
                : 'card-action has-icon device-chip'
            }
            aria-pressed={on}
            // It always plays on itself.
            disabled={speaker.id === entity.id}
            onClick={() => void send(groupCall(entity, speaker, on))}
          >
            <Icon name="speaker" size={20} />
            {speaker.shortName ?? speaker.name}
          </button>
        ))}
      </div>
    </section>
  );
};

/** What plays next, fetched again with each new track; left out when the speaker doesn't say. */
const UpNext = ({ entity }: { entity: FrameEntity }) => {
  const [queue, setQueue] = useState<{ track: string; queue: FrameMediaQueue }>();
  const track = `${entity.id}\n${entity.mediaTitle ?? ''}`;

  useEffect(() => {
    const abort = new AbortController();

    // A queue that fails to load is left out, as one the speaker doesn't share is.
    fetchMediaQueue(entity.id, abort.signal).then(
      (next) => setQueue({ track, queue: next }),
      () => undefined,
    );

    return () => abort.abort();
  }, [entity.id, track]);

  const items = queue?.track === track ? queue.queue.items : [];

  if (!items.length) return null;

  return (
    <section className="card media-queue" aria-labelledby="media-up-next">
      <h2 id="media-up-next" className="lock-note">
        Up next
      </h2>
      <ul className="upkeep-history">
        {items.map((item) => (
          <li key={`${item.title}\n${item.artist ?? ''}`}>
            <div className="strong">
              <div>{item.title}</div>
              {item.artist && <div className="lock-note">{item.artist}</div>}
            </div>
            {item.duration !== undefined && (
              <span className="mono lock-note">{trackTime(item.duration)}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

/** A speaker: its artwork and track, the transport, and the queue, volume and which speakers play. */
export const MediaDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const { state, send } = useHomeCall(entity);
  const area = useFrame('home')?.areas.find(({ id }) => id === entity.area);
  const [broken, setBroken] = useState<string>();
  const art = entity.mediaArt && entity.mediaArt !== broken ? entity.mediaArt : undefined;
  const byline = [entity.mediaArtist, entity.mediaAlbum].filter(Boolean).join(', ');

  return (
    <div className="detail media-detail">
      <DetailHeader
        title={entity.shortName ?? entity.name}
        subtitle={mediaLine(area?.name, entity, state)}
        onBack={onBack}
      />
      <div className="detail-body">
        <div className="media-now">
          <div className="media-art">
            {art ? (
              <img src={mediaArtUrl(entity.id, art)} alt="" onError={() => setBroken(art)} />
            ) : (
              <Icon name="speaker" size={96} strokeWidth={1.5} />
            )}
          </div>
          <div className="media-track">
            <span className="media-track-title">
              {entity.mediaTitle ?? (state === 'playing' ? 'Playing' : 'Nothing playing')}
            </span>
            {byline && <span className="media-track-artist climate-now">{byline}</span>}
          </div>
        </div>
        <div className="detail-side">
          <Progress entity={entity} state={state} send={send} />
          <Transport entity={entity} state={state} send={send} />
          <Volume entity={entity} send={send} />
          <PlayOn entity={entity} send={send} />
          <UpNext entity={entity} />
        </div>
      </div>
    </div>
  );
};
