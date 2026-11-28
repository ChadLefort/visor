import { WINDOW_BLUR, WINDOW_OPACITY, type WindowLook } from '@visor/shared/appearance/window-look';
import type { FC } from 'react';
import { Label, Slider, SliderOutput, SliderThumb, SliderTrack } from 'react-aria-components';

import {
  changeWindowLook,
  useCanChangeWindowLook,
  useWindowLook,
} from '~/web/window-look/useWindowLook';

type LookSliderProps = {
  id: string;
  label: string;
  value: number;
  minValue: number;
  maxValue: number;
  unit: string;
  onChange: (value: number) => void;
};

const LookSlider: FC<LookSliderProps> = ({
  id,
  label,
  value,
  minValue,
  maxValue,
  unit,
  onChange,
}) => (
  <Slider
    className="settings-slider"
    data-setting-id={id}
    value={value}
    minValue={minValue}
    maxValue={maxValue}
    onChange={onChange}
  >
    <Label>{label}</Label>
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

/**
 * The Mac app window's see-through look, like Ghostty's background-opacity and
 * background-blur-radius. It applies as the sliders move and the app keeps it, apart from the
 * Settings draft; only this Mac's own page shows it.
 */
export const WindowSettings: FC = () => {
  const look = useWindowLook();
  const canChange = useCanChangeWindowLook();

  if (!look || !canChange) return null;

  const change = (patch: Partial<WindowLook>) => changeWindowLook({ ...look, ...patch });

  return (
    <fieldset className="settings-section">
      <legend>Mac app window</legend>
      <p className="settings-section-description">
        Turn the opacity down to see the desktop behind Visor, and blur it so text stays easy to
        read.
      </p>
      <LookSlider
        id="window.opacity"
        label="Opacity"
        value={Math.round(look.opacity * 100)}
        minValue={WINDOW_OPACITY.min * 100}
        maxValue={WINDOW_OPACITY.max * 100}
        unit="%"
        onChange={(percent) => change({ opacity: percent / 100 })}
      />
      <LookSlider
        id="window.blur"
        label="Blur"
        value={look.blur}
        minValue={WINDOW_BLUR.min}
        maxValue={WINDOW_BLUR.max}
        unit=""
        onChange={(blur) => change({ blur })}
      />
    </fieldset>
  );
};
