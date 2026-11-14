import { useNavigate } from '@tanstack/react-router';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { RotateCcw } from 'lucide-react';
import type { FC } from 'react';

import { useSaveSettings } from '@/web/settings/useSettings';

export const RerunSetup: FC<{ snapshot: SettingsSnapshot; unsaved: boolean }> = ({
  snapshot,
  unsaved,
}) => {
  const save = useSaveSettings();
  const navigate = useNavigate();

  return (
    <fieldset className="settings-section" data-setting-id="account.setup">
      <legend>Setup</legend>
      <div className="settings-action-row">
        <p className="settings-section-description">
          Go through your profile, model sign-ins, tools and work folders again. Everything you set
          before stays until you change it.
          {/* Setup saves the settings too, so a draft here would be left on an old revision. */}
          {unsaved && ' Save or discard your settings changes first.'}
        </p>
        <Button
          className="button"
          isDisabled={save.isPending || unsaved}
          onPress={() =>
            save.mutate(
              {
                revision: snapshot.revision,
                settings: { ...snapshot.settings, setupComplete: false, setupRerun: true },
              },
              {
                onSuccess: () => {
                  void navigate({ to: '/' });
                },
                onError: (error) => toast.error("Couldn't start setup again", { error }),
              },
            )
          }
        >
          <RotateCcw size={16} aria-hidden="true" />
          Run setup again
        </Button>
      </div>
    </fieldset>
  );
};
