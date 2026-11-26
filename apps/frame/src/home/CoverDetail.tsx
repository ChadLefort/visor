import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';
import { useState } from 'react';

import { Icon, type IconName } from '../ui/Icon';
import { Choices } from './Choices';
import { DetailHeader } from './DetailHeader';
import { coverWords, POSITION_STEPS, positionText, tiltAt, TILTS } from './devices';
import { stateText } from './entity';
import { useAreaName } from './useAreaName';
import { useHeld } from './useHeld';
import { useHomeCall } from './useHomeCall';

import './devices.css';

// The side's width beside the window, for laying out the tilt's choices.
const SIDE_WIDTH = 748;

// The blind's slats, drawn down the whole window and hidden below the blind.
const SLATS = Array.from({ length: 26 }, (_, index) => index * 22);

/** How open a finger at `y` sets the window: the blind's foot follows it, in steps of 5. */
const openAt = (window: HTMLElement, y: number) => {
  const { top, height } = window.getBoundingClientRect();
  const share = Math.min(Math.max((y - top) / height, 0), 1);

  return Math.round((100 - share * 100) / 5) * 5;
};

/**
 * The window is the slider: the blind comes down from the top to where the cover is, and a finger
 * drags its foot, sent once on release since a motor can't follow every step. The range input over
 * it is the same control for a keyboard or a screen reader.
 */
const CoverWindow = ({
  position,
  onMove,
}: {
  position: number;
  onMove: (value: number) => void;
}) => {
  const [dragging, setDragging] = useState<number>();
  const shown = dragging ?? position;

  const release = () => {
    if (dragging !== undefined) onMove(dragging);

    setDragging(undefined);
  };

  return (
    <div
      className="cover-window"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(openAt(event.currentTarget, event.clientY));
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          setDragging(openAt(event.currentTarget, event.clientY));
      }}
      onPointerUp={release}
      onPointerCancel={() => setDragging(undefined)}
    >
      <div className="cover-sill" />
      <div className="cover-blind" style={{ height: `${100 - shown}%` }}>
        <svg className="cover-slats" aria-hidden="true">
          {SLATS.map((y) => (
            <rect key={y} x="0" y={y} width="100%" height="18" />
          ))}
        </svg>
        <div className="cover-rail">
          <span className="cover-handle" />
        </div>
      </div>
      <span className="cover-open">{positionText(shown)}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={shown}
        aria-label="Position"
        className="level-input"
        onChange={(event) => setDragging(Number(event.currentTarget.value))}
        onKeyUp={release}
        onBlur={release}
      />
    </div>
  );
};

const BigButton = ({
  label,
  glyph,
  disabled,
  onPress,
}: {
  label: string;
  glyph: IconName;
  disabled?: boolean;
  onPress: () => void;
}) => (
  <button type="button" className="cover-big" disabled={disabled} onClick={onPress}>
    <span className="cover-big-box">
      <Icon name={glyph} size={44} />
    </span>
    {label}
  </button>
);

const CoverMoveButtons = ({
  entity,
  disabled,
  onCall,
}: {
  entity: FrameEntity;
  disabled: boolean;
  onCall: (service: FrameHomeCall['service']) => void;
}) => {
  const words = coverWords(entity);

  return (
    <div className="cover-bigs" role="group" aria-label="Move">
      <BigButton
        label={words.up}
        glyph="arrowUp"
        disabled={disabled}
        onPress={() => onCall('open_cover')}
      />
      {entity.canStop && (
        <BigButton
          label="Stop"
          glyph="stop"
          disabled={disabled}
          onPress={() => onCall('stop_cover')}
        />
      )}
      <BigButton
        label={words.down}
        glyph="arrowDown"
        disabled={disabled}
        onPress={() => onCall('close_cover')}
      />
    </div>
  );
};

const CoverTilt = ({ tilt, onTilt }: { tilt: number; onTilt: (position: number) => void }) => (
  <Choices
    id="cover-tilt"
    title="Tilt"
    width={SIDE_WIDTH}
    options={TILTS.map(({ position: at }) => String(at))}
    current={String(tiltAt(tilt))}
    labelOf={(option) => TILTS.find(({ position: at }) => String(at) === option)?.label ?? option}
    onPick={(option) => onTilt(Number(option))}
  />
);

/**
 * A cover: up, stop when it can stop partway, and down; and when it reports them, the window as its
 * slider with the position's steps, and its tilt. A desk lift, which reports neither, is just its
 * three buttons. A garage door asks before it opens or moves, so it never moves ahead of Home
 * Assistant.
 */
export const CoverDetail = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const { send } = useHomeCall(entity);
  const position = useHeld(entity.position);
  const area = useAreaName(entity.area);
  const off = entity.state === 'unavailable' || entity.state === 'unknown';

  const call = (service: FrameHomeCall['service']) => void send({ entity: entity.id, service });

  const move = (value: number) => {
    const settle = entity.sensitive ? undefined : position.hold(value);

    void send({ entity: entity.id, service: 'set_cover_position', data: { position: value } }).then(
      settle,
    );
  };

  const subtitle = [area, stateText(entity)].filter(Boolean).join(', ');

  return (
    <div className="detail">
      <DetailHeader title={entity.name} subtitle={subtitle} onBack={onBack} />
      <div className="detail-body">
        {position.value !== undefined && (
          <CoverWindow position={Math.round(position.value)} onMove={move} />
        )}
        <div className="detail-side">
          <CoverMoveButtons entity={entity} disabled={off} onCall={call} />
          {position.value !== undefined && (
            <Choices
              id="cover-position"
              title="Position"
              width={SIDE_WIDTH}
              options={POSITION_STEPS.map(String)}
              current={String(Math.round(position.value))}
              labelOf={(option) => `${option}%`}
              onPick={(option) => move(Number(option))}
            />
          )}
          {entity.tilt !== undefined && (
            <CoverTilt
              tilt={entity.tilt}
              onTilt={(at) =>
                void send({
                  entity: entity.id,
                  service: 'set_cover_tilt_position',
                  data: { position: at },
                })
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};
