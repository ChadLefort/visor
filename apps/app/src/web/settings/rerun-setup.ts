import { useNavigate } from '@tanstack/react-router';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { toast } from '@visor/ui/toast';

import { useSaveSettings } from './useSettings';

/** Sends the owner through setup again, keeping everything they set, from the given settings. */
export const useRerunSetup = () => {
  const save = useSaveSettings();
  const navigate = useNavigate();

  return {
    pending: save.isPending,
    start: ({ revision, settings }: SettingsSnapshot) =>
      save.mutate(
        { revision, settings: { ...settings, setupComplete: false, setupRerun: true } },
        {
          onSuccess: () => {
            void navigate({ to: '/' });
          },
          onError: (error) => toast.error("Couldn't start setup again", { error }),
        },
      ),
  };
};
