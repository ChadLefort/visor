import { getVersionBumpLabel } from '@visor/cli-shared/features/packages/api';
import { icons } from '@visor/cli-shared/theme/icons';

const getVersionIcon = (bump: string) => {
  if (bump === 'major') return icons.bolt;

  if (bump === 'minor') return icons.upgrade;

  return icons.success;
};

export const getVersionItems = (currentVersion: string, versions: string[]) =>
  versions.map((version) => {
    const bump = getVersionBumpLabel(currentVersion, version);

    return {
      label: `${version}  (${bump})`,
      value: version,
      icon: getVersionIcon(bump),
    };
  });
