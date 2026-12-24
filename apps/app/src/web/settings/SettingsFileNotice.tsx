import { useQuery } from '@tanstack/react-query';
import { SETTINGS_FILE_KEPT, settingsFileProblem } from '@visor/shared/settings/settings-file';
import type { FC } from 'react';

import { settingsFileOptions } from './data';

export const SettingsFileNotice: FC = () => {
  const { data } = useQuery(settingsFileOptions);
  const problem = data && settingsFileProblem(data);

  if (!problem) return null;

  return (
    <div className="notice settings-notice" role="alert">
      <span>
        {SETTINGS_FILE_KEPT} {problem}
      </span>
    </div>
  );
};
