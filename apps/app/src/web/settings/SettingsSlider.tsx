import type { FC, ReactNode } from 'react';
import { Label, Slider, SliderOutput, SliderThumb, SliderTrack } from 'react-aria-components';
import type { SliderProps } from 'react-aria-components';

import './assets/settings-slider.css';

export const SettingsSliderTrack: FC<{ children?: ReactNode }> = ({ children }) => (
  <SliderTrack className="settings-slider-track">
    {({ state }) => (
      <>
        <span
          className="settings-slider-fill"
          style={{ width: `${state.getThumbPercent(0) * 100}%` }}
        />
        {children}
        <SliderThumb className="settings-slider-thumb" />
      </>
    )}
  </SliderTrack>
);

type LookSliderProps = Pick<
  SliderProps<number>,
  'value' | 'minValue' | 'maxValue' | 'onChange' | 'onChangeEnd'
> & {
  id?: string;
  label: string;
  labelClassName?: string;
  unit: string;
};

export const LookSlider: FC<LookSliderProps> = ({ id, label, labelClassName, unit, ...slider }) => (
  <Slider {...slider} className="settings-slider" data-setting-id={id}>
    <Label className={labelClassName}>{label}</Label>
    <SliderOutput>{({ state }) => `${state.getThumbValue(0)}${unit}`}</SliderOutput>
    <SettingsSliderTrack />
  </Slider>
);
