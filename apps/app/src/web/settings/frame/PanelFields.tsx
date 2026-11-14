import { FRAME_LIGHT_STEPS, FrameLightStepsSchema } from '@visor/shared/frame';
import { Input } from '@visor/ui/controls';
import { type FC, useId, useState } from 'react';
import {
  Button,
  Group,
  Label,
  NumberField,
  Slider,
  SliderOutput,
  SliderThumb,
  SliderTrack,
  TextField,
} from 'react-aria-components';
import * as z from 'zod/mini';

type NameProps = {
  label: string;
  value: string;
  maxLength: number;
  /** Called on Enter or leaving the field, with the trimmed text when it changed. */
  onCommit: (value: string) => void;
};

/** A name that saves once it's typed: on Enter or on leaving the field, never while typing. */
export const NameField: FC<NameProps> = ({ label, value, maxLength, onCommit }) => {
  const [draft, setDraft] = useState<string>();
  const shown = draft ?? value;

  const commit = () => {
    const next = shown.trim();

    setDraft(undefined);

    if (next && next !== value) onCommit(next);
  };

  return (
    <TextField className="field" value={shown} onChange={setDraft} maxLength={maxLength}>
      <Label className="se-label">{label}</Label>
      <Input
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();

          if (event.key === 'Escape') setDraft(undefined);
        }}
      />
    </TextField>
  );
};

type SliderProps = {
  label: string;
  value: number;
  minValue: number;
  maxValue: number;
  unit: string;
  /** While it's dragged, for the preview to follow. */
  onDraft: (value: number) => void;
  /** Once it's let go or stepped, with the value to save. */
  onCommit: (value: number) => void;
};

/** A slider that previews as it moves and saves once it's let go, as Settings, Appearance's do. */
export const LookSlider: FC<SliderProps> = ({
  label,
  value,
  minValue,
  maxValue,
  unit,
  onDraft,
  onCommit,
}) => (
  <Slider
    className="settings-slider"
    value={value}
    minValue={minValue}
    maxValue={maxValue}
    onChange={onDraft}
    onChangeEnd={onCommit}
  >
    <Label className="se-label">{label}</Label>
    <SliderOutput>{({ state }) => `${state.getThumbValue(0)}${unit}`}</SliderOutput>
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
  </Slider>
);

type StepsProps = {
  value: readonly number[] | undefined;
  onChange: (steps: number[] | undefined) => void;
};

const SLOTS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;

/**
 * A light's five quick brightness steps as five small numbers. A list going up saves; Reset goes
 * back to the defaults.
 */
export const StepsField: FC<StepsProps> = ({ value, onChange }) => {
  const label = useId();
  const saved = value ?? [...FRAME_LIGHT_STEPS];
  const [draft, setDraft] = useState<number[]>();
  const shown = draft ?? saved;
  const valid = z.safeParse(FrameLightStepsSchema, shown).success;

  const set = (index: number, step: number) => {
    const next = shown.map((item, at) => (at === index ? step : item));

    if (z.safeParse(FrameLightStepsSchema, next).success) {
      setDraft(undefined);
      onChange(next);
    } else setDraft(next);
  };

  return (
    <div className="se-stack">
      <span className="se-row">
        <span className="se-label" id={label}>
          Quick brightness
        </span>
        <Button
          className="se-link"
          isDisabled={!value && !draft}
          onPress={() => {
            setDraft(undefined);
            onChange(undefined);
          }}
        >
          Reset
        </Button>
      </span>
      <Group className="se-steps" aria-labelledby={label} isInvalid={!valid}>
        {SLOTS.map((slot, index) => (
          <NumberField
            key={slot}
            aria-label={`${slot} step, percent`}
            className="field se-step"
            minValue={1}
            maxValue={100}
            step={1}
            value={shown[index] ?? 0}
            onChange={(step) => Number.isFinite(step) && set(index, Math.round(step))}
          >
            <Input />
          </NumberField>
        ))}
      </Group>
      <span className="se-note" role={valid ? undefined : 'alert'}>
        {valid ? 'Percent, the taps on the light card.' : 'Each step is above the one before it.'}
      </span>
    </div>
  );
};
