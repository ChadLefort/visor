import type { FC } from 'react';
import { SliderThumb, SliderTrack } from 'react-aria-components';

/** A Settings slider's track, filled up to its thumb. */
export const FilledSliderTrack: FC = () => (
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
);
