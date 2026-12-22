import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { PACKAGES_KEY } from '@visor/cli-shared/features/packages/packages';
import type { PackageStatus } from '@visor/cli-shared/features/packages/packages';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { ReleaseNotes } from './ReleaseNotes';

const PackageMark = ({ outdated }: PackageStatus) => {
  const hex = useHex();

  return (
    <span fg={outdated ? hex.warn : hex.success}>{outdated ? icons.upgrade : icons.checkmark}</span>
  );
};

const packageItem = (pkg: PackageStatus) => ({
  id: pkg.name,
  label: pkg.name,
  mark: <PackageMark {...pkg} />,
  detail: pkg.outdated ? `${pkg.current} ${icons.arrow} ${pkg.outdated.latest}` : pkg.current,
  group: pkg.outdated ? 'Behind' : 'Up to date',
  run: () => showPopup(<ReleaseNotes pkg={pkg} onLeave={() => showPopup(<PackageList />)} />),
});

export const PackageList = () => {
  const { tools } = useApp();
  const { data, error } = useQuery({ queryKey: PACKAGES_KEY, queryFn: tools.packages });
  const packages = data ?? [];
  const behind = packages.filter(({ outdated }) => outdated);

  return (
    <Picker
      title="Upgrade a package"
      about={behind.length ? `${behind.length} behind` : undefined}
      note={error ? [{ text: `No packages to read. ${error.message}`, tone: 'error' }] : undefined}
      wide
      items={[...behind, ...packages.filter(({ outdated }) => !outdated)].map(packageItem)}
      empty={data || error ? 'No packages here.' : 'Checking for updates...'}
    />
  );
};
