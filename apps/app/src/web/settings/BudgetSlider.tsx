import { aboutTokens } from '@visor/shared/agents/memory';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Label,
  Slider,
  SliderOutput,
  SliderThumb,
  SliderTrack,
  Text,
} from 'react-aria-components';

import './assets/settings-slider.css';
import './assets/budget-slider.css';

type Range = { min: number; max: number; step: number };

const sizeOf = (characters: number) =>
  `${characters.toLocaleString()} characters, about ${aboutTokens(characters).toLocaleString()} tokens`;

type BudgetSliderProps = {
  id: string;
  label: string;
  saved: number | undefined;
  fallback: number;
  fallbackName: string;
  reset: string;
  range: Range;
  disabled: boolean;
  onChange: (value: number | undefined) => void;
};

export const BudgetSlider: FC<BudgetSliderProps> = ({
  id,
  label,
  saved,
  fallback,
  fallbackName,
  reset,
  range,
  disabled,
  onChange,
}) => {
  const value = saved ?? fallback;
  const [dragged, setDragged] = useState<number>();

  return (
    <div className="budget-slider" data-setting-id={id}>
      <Slider
        className="settings-slider"
        value={dragged ?? value}
        minValue={range.min}
        maxValue={range.max}
        step={range.step}
        isDisabled={disabled}
        onChange={setDragged}
        onChangeEnd={(next) => {
          setDragged(undefined);

          if (next !== value) onChange(next === fallback ? undefined : next);
        }}
      >
        <Label>{label}</Label>
        <SliderOutput>{({ state }) => sizeOf(state.getThumbValue(0))}</SliderOutput>
        <SliderTrack className="settings-slider-track">
          {({ state }) => (
            <>
              <span
                className="settings-slider-fill"
                style={{ width: `${state.getThumbPercent(0) * 100}%` }}
              />
              <span
                className="budget-slider-fallback"
                style={{ left: `${state.getValuePercent(fallback) * 100}%` }}
                aria-hidden="true"
              />
              <SliderThumb className="settings-slider-thumb" />
            </>
          )}
        </SliderTrack>
        <Text slot="description" className="budget-slider-about">
          {fallbackName} {fallback.toLocaleString()} characters
        </Text>
      </Slider>
      <Button
        className="button button-quiet budget-slider-reset"
        aria-label={`${reset}: ${label}`}
        isDisabled={disabled || saved === undefined}
        onPress={() => onChange(undefined)}
      >
        {reset}
      </Button>
    </div>
  );
};
