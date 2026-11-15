import {
  describeEnvironmentChanges,
  describeShellProblem,
  type EnvironmentNotice,
} from '@visor/shared/background';
import { Button } from '@visor/ui/controls';
import type { FC } from 'react';
import { Switch } from 'react-aria-components';

import { useDesktopRestart, useDesktopStop } from '@/web/commands/useDesktopMenu';
import { mutateWithRetry } from '@/web/shared/mutate-with-retry';

import { useBackground, useSetBackground } from '../background';

// Names and reasons only, never a value.
const noticeText = ({ changes, unread }: EnvironmentNotice) =>
  unread
    ? `Visor couldn't read your shell environment (${describeShellProblem(unread)}), so the backend runs with the one Visor read at an earlier launch. Fix your shell profile, then restart the backend.`
    : `Your shell environment changed since the backend started (${changes ? describeEnvironmentChanges(changes) : ''}). Restart the backend to apply it.`;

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
      <Switch
        className="switch"
        isSelected={save.isPending ? save.variables : background.data.enabled}
        isDisabled={save.isPending}
        onChange={(enabled) =>
          mutateWithRetry(
            save.mutate,
            enabled,
            `Couldn't turn ${enabled ? 'on' : 'off'} starting at login`,
          )
        }
        data-setting-field
        data-setting-id="background.login"
      >
        <span className="settings-switch-label" data-setting-label>
          <strong>Start Visor when you log in</strong>
          <span>
            Crons, Discord and your other devices can reach this computer before you open the app.
          </span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </Switch>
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
