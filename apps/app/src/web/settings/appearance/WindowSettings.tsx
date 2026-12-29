import { WINDOW_BLUR, WINDOW_OPACITY } from '@visor/shared/appearance/window-look';
import type { WindowLook } from '@visor/shared/appearance/window-look';
import type { FC } from 'react';

import {
  changeWindowLook,
  useCanChangeWindowLook,
  useWindowLook,
} from '~/web/window-look/useWindowLook';

import { LookSlider } from '../SettingsSlider';

export const WindowSettings: FC = () => {
  const look = useWindowLook();
  const canChange = useCanChangeWindowLook();

  if (!look || !canChange) return null;

  const change = (patch: Partial<WindowLook>) => changeWindowLook({ ...look, ...patch });

  return (
    <fieldset className="settings-section">
      <legend>Mac app window</legend>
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
