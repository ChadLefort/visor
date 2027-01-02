import { useState } from 'react';

import { OWN_PACKAGES, PACKAGES_OF } from './platform';
import type { InstallWay, Package, Platform } from './platform';
import type { Downloads } from './release';
import { usePlatform } from './usePlatform';

const ownWay = (platform: Platform, downloads: Downloads): InstallWay => {
  if (platform === 'mac' || platform === 'other') return 'mac';

  if (platform === 'windows') return downloads.windows ? 'windows' : 'mac';

  return 'linux';
};

export const useInstall = (downloads: Downloads) => {
  const platform = usePlatform();
  const [picked, setPicked] = useState<InstallWay>();
  const [chosen, setChosen] = useState<Partial<Record<InstallWay, Package>>>({});

  const way = picked ?? ownWay(platform, downloads);
  const offered: readonly Package[] = PACKAGES_OF[way];
  const own = offered.find((each) => OWN_PACKAGES[platform].includes(each));

  return {
    way,
    pickWay: setPicked,
    file: chosen[way] ?? own ?? (picked && offered[0]),
    pickFile: (file: Package) => {
      setPicked(way);
      setChosen((before) => ({ ...before, [way]: file }));
    },
  };
};

export type InstallChoice = ReturnType<typeof useInstall>;
