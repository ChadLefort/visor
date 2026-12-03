import { describeEnvironmentChanges, describeShellProblem } from '@visor/shared/background';
import type { EnvironmentNotice } from '@visor/shared/background';
import { Button } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { useDesktopRestart, useDesktopStop } from '~/web/commands/useDesktopMenu';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

import { useBackground, useSetBackground, useSetKeepEnvironment } from '../background';

const noticeText = ({ changes, unread }: EnvironmentNotice) =>
  unread
    ? `Visor couldn't read your shell environment because ${describeShellProblem(unread)}, so the backend uses the one from an earlier launch. Fix your shell profile, then restart the backend.`
    : `Your shell environment changed since the backend started (${changes ? describeEnvironmentChanges(changes) : ''}). Restart the backend to apply it.`;

const KeepEnvironmentSwitch: FC<{ keep: boolean }> = ({ keep }) => {
  const save = useSetKeepEnvironment();

  return (
    <SwitchField
      isSelected={save.isPending ? save.variables : keep}
      isDisabled={save.isPending}
      onChange={(next) =>
        mutateWithRetry(
          save.mutate,
          next,
          `Couldn't turn ${next ? 'on' : 'off'} starting with the last environment`,
        )
      }
    >
      <SwitchButton className="switch" data-setting-field data-setting-id="background.environment">
        <span className="settings-switch-label" data-setting-label>
          <strong>Start with the environment from the last launch</strong>
          <span>
            Starts the backend at once from a Keychain copy of your shell environment. Turn this off
            if your shell profile prompts for a secret, since the copy keeps it.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
  );
};

/**
 * Starting the backend at login, so crons, Discord and other devices reach this computer before
 * the app opens. Quitting the app leaves it running either way; only this computer's page in the
 * app shows it, and the change applies from the next login.
 */
export const BackgroundSettings: FC = () => {
  const background = useBackground();
  const save = useSetBackground();
  const restart = useDesktopRestart();
  const stop = useDesktopStop();

  if (!restart || !background.data?.available) return null;

  const { environment } = background.data;

  return (
    <fieldset className="settings-section">
      <legend>Background</legend>
      <p className="settings-section-description">
        These controls apply only to this computer. Visor keeps running when you quit the app.
      </p>
      {environment && (
        <div className="notice settings-notice" role="status">
          <span>{noticeText(environment)}</span>
          <Button className="button button-quiet" onPress={() => restart()}>
            Restart backend
          </Button>
        </div>
      )}
      <SwitchField
        isSelected={save.isPending ? save.variables : background.data.enabled}
        isDisabled={save.isPending}
        onChange={(enabled) =>
          mutateWithRetry(
            save.mutate,
            enabled,
            `Couldn't turn ${enabled ? 'on' : 'off'} starting at login`,
          )
        }
      >
        <SwitchButton className="switch" data-setting-field data-setting-id="background.login">
          <span className="settings-switch-label" data-setting-label>
            <strong>Start Visor when you log in</strong>
            <span>
              Crons, Discord and your other devices can reach this computer before you open the app.
            </span>
          </span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
      {background.data.keepEnvironment !== undefined && (
        <KeepEnvironmentSwitch keep={background.data.keepEnvironment} />
      )}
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
