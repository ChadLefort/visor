import {
  FRAME_BRIGHTNESS_RANGE,
  type FrameBrightness,
  type FrameSettingsView,
} from '@visor/shared/frame';
import { Sun } from 'lucide-react';
import { type FC, useId, useState } from 'react';
import {
  Label,
  Slider,
  SliderOutput,
  SliderThumb,
  SliderTrack,
  Switch,
} from 'react-aria-components';

import type { useFrameChange } from './frame-save';

const { day: DAY, night: NIGHT } = FRAME_BRIGHTNESS_RANGE;

type LevelProps = {
  label: string;
  value: number;
  range: { min: number; max: number };
  disabled?: boolean;
  /** While it's dragged. */
  onMove: (value: number) => void;
  /** Once it's let go or stepped, with the value to save. */
  onCommit: (value: number) => void;
};

// A backlight level in percent, its label beside the track and its value after it.
const Level: FC<LevelProps> = ({ label, value, range, disabled = false, onMove, onCommit }) => (
  <Slider
    className="sp-level"
    value={value}
    minValue={range.min}
    maxValue={range.max}
    isDisabled={disabled}
    onChange={onMove}
    onChangeEnd={onCommit}
  >
    <Label className="sp-label">{label}</Label>
    <SliderTrack className="settings-slider-track">
      {({ state }) => (
        <>
          <span
            className="settings-slider-fill"
            style={{ width: `${state.getThumbPercent(0) * 100}%` }}
          />
          <SliderThumb className="settings-slider-thumb" />
        </>
      )}
    </SliderTrack>
    <SliderOutput>{({ state }) => (disabled ? 'Auto' : `${state.getThumbValue(0)}%`)}</SliderOutput>
  </Slider>
);

type CardProps = {
  view: FrameSettingsView;
  change: ReturnType<typeof useFrameChange>;
};

/**
 * Brightness: the frame's backlight by day, or its own system brightness, and on the night clock.
 * Each level saves once it's let go, and every frame follows.
 */
export const BrightnessCard: FC<CardProps> = ({ view, change }) => {
  const title = useId();
  const [moving, setMoving] = useState<FrameBrightness>();
  // The day level to go back to when the frame's own brightness is turned off again.
  const [lastDay, setLastDay] = useState(view.brightness.day ?? DAY.start);
  const brightness = moving ?? view.brightness;
  const own = brightness.day === undefined;

  const save = (next: FrameBrightness, done: string) => {
    setMoving(undefined);

    if (next.day === view.brightness.day && next.night === view.brightness.night) return;

    change({ brightness: next }, done);
  };

  const commitDay = (day: number) => {
    setLastDay(day);
    save({ ...brightness, day }, `By day the frame is at ${day}%.`);
  };

  return (
    <section className="sp-bright" aria-labelledby={title} data-setting-id="frame.brightness">
      <div className="sp-bright-head">
        <h2 id={title} className="sp-h2 sp-h2-small">
          <Sun size={18} aria-hidden="true" />
          Brightness
        </h2>
        <Switch
          className="switch"
          isSelected={own}
          onChange={(on) =>
            on
              ? save({ night: brightness.night }, 'By day the frame keeps its own brightness.')
              : save(
                  { day: lastDay, night: brightness.night },
                  `By day the frame is at ${lastDay}%.`,
                )
          }
        >
          <span className="switch-track" aria-hidden="true" />
          <span className="sp-label">The frame's own by day</span>
        </Switch>
      </div>
      <Level
        label="By day"
        value={brightness.day ?? lastDay}
        range={DAY}
        disabled={own}
        onMove={(day) => setMoving({ ...brightness, day })}
        onCommit={commitDay}
      />
      <Level
        label="At night"
        value={brightness.night}
        range={NIGHT}
        onMove={(night) => setMoving({ ...brightness, night })}
        onCommit={(night) => save({ ...brightness, night }, `At night the frame is at ${night}%.`)}
      />
    </section>
  );
};
