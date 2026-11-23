import {
  FRAME_BRIGHTNESS_DEFAULT,
  FRAME_BRIGHTNESS_RANGE,
  type FrameBrightness,
} from '@visor/shared/frame';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { type PointerEvent, useState } from 'react';

import { store, useFrame } from '../data/store';
import { clockText } from '../time/format';
import { OwnerIcon } from '../ui/OwnerIcon';
import { changeBrightness } from './api';
import * as look from './look';
import { Toggle } from './Toggle';

const { day: DAY_RANGE, night: NIGHT_RANGE } = FRAME_BRIGHTNESS_RANGE;

const AWAKE_MS = 3_600_000;

type Range = { readonly min: number; readonly max: number };

const clamp = (value: number, { min, max }: Range) => Math.min(max, Math.max(min, value));

/** The level under a finger `x` px from the page's left, along the track. */
const levelAt = (event: PointerEvent<HTMLElement>, range: Range) => {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const share = width > 0 ? (event.clientX - left) / width : 0;

  return clamp(Math.round(range.min + share * (range.max - range.min)), range);
};

/**
 * A large slider that follows the finger from where it lands, holding it so nothing scrolls or
 * swipes under it; the range input under it is the same control for a keyboard or a screen reader.
 */
const Slider = ({
  label,
  range,
  value,
  disabled = false,
  onMove,
  onRelease,
}: {
  label: string;
  range: Range;
  value: number;
  disabled?: boolean;
  onMove: (value: number) => void;
  onRelease: () => void;
}) => {
  const share = (clamp(value, range) - range.min) / (range.max - range.min);

  return (
    <div
      style={look.track(disabled)}
      onPointerDown={(event) => {
        if (disabled) return;

        event.currentTarget.setPointerCapture(event.pointerId);
        onMove(levelAt(event, range));
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) onMove(levelAt(event, range));
      }}
      onPointerUp={onRelease}
      onPointerCancel={onRelease}
    >
      <span style={look.fill(share, disabled)} />
      <span style={look.thumb(share, disabled)} />
      <input
        type="range"
        className="level-input"
        min={range.min}
        max={range.max}
        step={1}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onMove(Number(event.currentTarget.value))}
        onKeyUp={onRelease}
        onBlur={onRelease}
      />
    </div>
  );
};

const NightBrightness = ({ brightness }: { brightness: FrameBrightness }) => {
  const [night, setNight] = useState<number>();
  const shown = night ?? brightness.night;

  const release = () => {
    if (night === undefined) return;

    setNight(undefined);
    void changeBrightness({ ...brightness, night });
  };

  return (
    <>
      <div style={look.LABEL_ROW}>
        <span style={look.LABEL}>At night</span>
        <span>{`${shown}%`}</span>
      </div>
      <Slider
        label="Brightness at night"
        range={NIGHT_RANGE}
        value={shown}
        onMove={setNight}
        onRelease={release}
      />
    </>
  );
};

/**
 * The day's brightness, the frame's own brightness instead, and the night clock's. The day's level
 * applies at once while it's dragged and every frame takes it once it's let go; the night's on let
 * go. Both go to Visor whole.
 */
const Brightness = () => {
  const brightness = useFrame('brightness') ?? FRAME_BRIGHTNESS_DEFAULT;
  const preview = useFrame('preview');
  const own = brightness.day === undefined;
  const day = preview ?? brightness.day ?? DAY_RANGE.start;

  const releaseDay = () => {
    const level = store.get('preview');

    if (level === undefined) return;

    store.set('preview', undefined);
    void changeBrightness({ day: level, night: brightness.night });
  };

  return (
    <>
      <div style={look.LABEL_ROW}>
        <span style={look.LABEL}>Brightness</span>
        <span style={own ? look.MUTED : undefined}>{own ? 'Frame’s own' : `${day}%`}</span>
      </div>
      <Slider
        label="Brightness"
        range={DAY_RANGE}
        value={day}
        disabled={own}
        onMove={(level) => store.set('preview', level)}
        onRelease={releaseDay}
      />
      <Toggle
        on={own}
        label="Use the frame’s own brightness"
        onToggle={() =>
          void changeBrightness(
            own ? { day: DAY_RANGE.start, night: brightness.night } : { night: brightness.night },
          )
        }
      />
      <NightBrightness brightness={brightness} />
    </>
  );
};

/** A large button with its icon, its name and a line under it. */
const BigButton = ({
  icon,
  title,
  note,
  pressed,
  onPress,
}: {
  icon: FrameIconName;
  title: string;
  note: string;
  pressed?: boolean;
  onPress: () => void;
}) => (
  <button
    type="button"
    aria-pressed={pressed}
    style={look.bigButton(pressed === true)}
    onClick={onPress}
  >
    <OwnerIcon name={icon} size={28} />
    <span style={look.BIG_WORDS}>
      {title}
      <span style={look.NOTE}>{note}</span>
    </span>
  </button>
);

/**
 * The screen's column: its brightness by day and at night, Stay awake for an hour, and the night
 * clock now. Stay awake and the night clock are this frame's alone.
 */
export const Screen = ({ onNightNow }: { onNightNow: () => void }) => {
  const awake = useFrame('awake');

  return (
    <div style={look.COLUMN}>
      <h3 style={look.HEADING}>Screen</h3>
      <Brightness />
      <div style={look.BIG_BUTTONS}>
        <BigButton
          icon="eye"
          title={awake === undefined ? 'Stay awake' : `Awake until ${clockText(new Date(awake))}`}
          note={awake === undefined ? 'For an hour, no photos or night' : 'Tap to end it now'}
          pressed={awake !== undefined}
          onPress={() =>
            store.set('awake', awake === undefined ? Date.now() + AWAKE_MS : undefined)
          }
        />
        <BigButton
          icon="moon"
          title="Night clock now"
          note="Until you touch it"
          onPress={onNightNow}
        />
      </div>
    </div>
  );
};
