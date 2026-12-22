import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { FRAME_BRIGHTNESS_DEFAULT, FRAME_BRIGHTNESS_RANGE } from '@visor/frame-shared/wire/frame';
import type { FrameBrightness } from '@visor/frame-shared/wire/frame';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useState } from 'react';
import type { PointerEvent } from 'react';

import { store, useFrame } from '../data/store';
import { OwnerIcon } from '../ui/OwnerIcon';
import { changeBrightness } from './api';
import { Toggle } from './Toggle';

const { day: DAY_RANGE, night: NIGHT_RANGE } = FRAME_BRIGHTNESS_RANGE;

type Range = { readonly min: number; readonly max: number };

const clamp = (value: number, { min, max }: Range) => Math.min(max, Math.max(min, value));

const levelAt = (event: PointerEvent<HTMLElement>, range: Range) => {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const share = width > 0 ? (event.clientX - left) / width : 0;

  return clamp(Math.round(range.min + share * (range.max - range.min)), range);
};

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
      className={disabled ? 'quick-track is-disabled' : 'quick-track'}
      style={cssVars({ '--share': share })}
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
      <span className="quick-fill" />
      <span className="quick-thumb" />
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
      <div className="quick-label-row">
        <span className="quick-label">At night</span>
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
      <div className="quick-label-row">
        <span className="quick-label">Brightness</span>
        <span className={own ? 'quick-muted' : undefined}>{own ? 'Frame’s own' : `${day}%`}</span>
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
    className={pressed === true ? 'quick-big-button is-on' : 'quick-big-button'}
    onClick={onPress}
  >
    <OwnerIcon name={icon} size={28} />
    <span className="quick-big-words">
      {title}
      <span className="quick-note">{note}</span>
    </span>
  </button>
);

export const Screen = ({ onNightNow }: { onNightNow: () => void }) => {
  const awake = useFrame('awake');

  return (
    <div className="quick-column">
      <h3 className="quick-heading">Screen</h3>
      <Brightness />
      <div className="quick-big-buttons">
        <BigButton
          icon="eye"
          title={awake ? 'Staying awake' : 'Stay awake'}
          note={awake ? 'Tap to end it' : 'Until you tap it again, no photos or night'}
          pressed={awake === true}
          onPress={() => store.set('awake', awake ? undefined : true)}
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
