import { Button } from '@visor/ui/controls';
import type { FC } from 'react';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';

type SettingsNoticesProps = {
  restartRequired: boolean;
  changedElsewhere: boolean;
  reloadDisabled: boolean;
  refreshing: boolean;
  onReload: () => void;
};

export const SettingsNotices: FC<SettingsNoticesProps> = ({
  restartRequired,
  changedElsewhere,
  reloadDisabled,
  refreshing,
  onReload,
}) => {
  const restart = useDesktopRestart();

  return (
    <>
      {restartRequired && (
        <div className="notice settings-notice" role="status">
          <span>
            Restart Visor's backend to apply some saved changes (network, browser or automatic Jira
            intake).
            {restart && ' Quitting the app leaves it running.'}
          </span>
          {restart && (
            <Button className="button button-quiet" onPress={() => restart()}>
              Restart backend
            </Button>
          )}
        </div>
      )}
      {changedElsewhere && (
        <div className="notice settings-notice" role="status">
          <span>Settings changed elsewhere. Your draft is kept.</span>
          <Button className="button button-quiet" onPress={onReload} isDisabled={reloadDisabled}>
            {refreshing ? 'Reloading...' : 'Reload saved settings'}
          </Button>
        </div>
      )}
    </>
  );
};
