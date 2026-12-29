import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

import { useBackground, useSetBackground } from '../background';
import { SettingSwitch } from '../SettingSwitch';

export const BackgroundSettings: FC = () => {
  const background = useBackground();
  const save = useSetBackground();
  const bridge = useDesktopBridge();
  const stop = bridge?.stopBackend;

  if (!bridge?.restartBackend || !background.data?.available) return null;

  return (
    <fieldset className="settings-section">
      <legend>Background</legend>
      <p className="settings-section-description">Visor keeps running when you quit the app.</p>
      <SettingSwitch
        label="Start Visor when you log in"
        settingId="background.login"
        isSelected={save.isPending ? save.variables : background.data.enabled}
        isDisabled={save.isPending}
        onChange={(enabled) =>
          mutateWithRetry(
            save.mutate,
            enabled,
            `Couldn't turn ${enabled ? 'on' : 'off'} starting at login`,
          )
        }
      />
      <div className="settings-actions">
        {stop && (
          <Button className="button button-secondary" onPress={stop}>
            Stop Visor’s backend
          </Button>
        )}
      </div>
    </fieldset>
  );
};
