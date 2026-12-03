import type { SettingsSnapshot } from '@visor/shared/settings/settings';
import { Button } from '@visor/ui/controls/controls';
import { RotateCcw } from 'lucide-react';
import type { FC } from 'react';

import { useRerunSetup } from '~/web/settings/rerun-setup';

export const RerunSetup: FC<{ snapshot: SettingsSnapshot; unsaved: boolean }> = ({
  snapshot,
  unsaved,
}) => {
  const rerun = useRerunSetup();

  return (
    <fieldset className="settings-section" data-setting-id="account.setup">
      <legend>Setup</legend>
      <div className="settings-action-row">
        <p className="settings-section-description">
          Go through your profile, model sign-ins, tools, projects, Jira and GitHub again.
          Everything you set before stays until you change it.
          {/* Setup saves the settings too, so a draft here would be left on an old revision. */}
          {unsaved && ' Save or discard your settings changes first.'}
        </p>
        <Button
          className="button"
          isDisabled={rerun.pending || unsaved}
          onPress={() => rerun.start(snapshot)}
        >
          <RotateCcw size={16} aria-hidden="true" />
          Run setup again
        </Button>
      </div>
    </fieldset>
  );
};
