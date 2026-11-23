import { useQuery } from '@tanstack/react-query';
import { settingsFileProblem } from '@visor/shared/settings-file';
import type { FC } from 'react';

import { settingsFileOptions } from './data';

/** What's wrong with config.json while it doesn't read, and that Visor kept the last settings that did. */
export const SettingsFileNotice: FC = () => {
  const { data } = useQuery(settingsFileOptions);
  const problem = data && settingsFileProblem(data);

  if (!problem) return null;

  return (
    <div className="notice settings-notice" role="alert">
      <span>Visor kept your last settings that read, and won't save until you fix {problem}</span>
    </div>
  );
};
