import { FRAME_BRIGHTNESS_RANGE } from '@visor/frame-shared/wire/frame';
import type { FrameBrightness, FrameSettingsView } from '@visor/frame-shared/wire/frame';
import { Sun } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import {
  Label,
  Slider,
  SliderOutput,
  SliderThumb,
  SliderTrack,
  SwitchButton,
  SwitchField,
} from 'react-aria-components';

import type { useFrameChange } from './frame-save';

const { day: DAY, night: NIGHT } = FRAME_BRIGHTNESS_RANGE;

type LevelProps = {
  label: string;
  value: number;
  range: { min: number; max: number };
  disabled?: boolean;
  onMove: (value: number) => void;
  onCommit: (value: number) => void;
};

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

export const BrightnessCard: FC<CardProps> = ({ view, change }) => {
  const title = useId();
  const [moving, setMoving] = useState<FrameBrightness>();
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
        <SwitchField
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
          <SwitchButton className="switch">
            <span className="switch-track" aria-hidden="true" />
            <span className="sp-label">The frame's own by day</span>
          </SwitchButton>
        </SwitchField>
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
