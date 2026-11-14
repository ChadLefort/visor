import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { PackageSelectItemLabel } from './item-label';
import type { PackageWithStatus } from './types';
import { PackageUpgradeVersionView } from './version-view';

export const PackageSelectStep = ({
  packages,
  onBack,
  onSelectPackage,
}: {
  packages: PackageWithStatus[];
  onBack: () => void;
  onSelectPackage: (pkg: PackageWithStatus) => void;
}) => {
  const hex = useHex();

  const items = packages.map((pkg) => ({
    label: pkg.outdated
      ? `${pkg.name}@${pkg.current} ${pkg.outdated.latest}`
      : `${pkg.name}@${pkg.current}`,
    value: pkg.name,
    renderLabel: (isFocused: boolean) => (
      <PackageSelectItemLabel
        packageName={pkg.name}
        currentVersion={pkg.current}
        latestVersion={pkg.outdated?.latest}
        isFocused={isFocused}
      />
    ),
  }));

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <Header icon={null} title="Select a package to upgrade:" />
      <text fg={hex.muted}>
        {icons.upgrade} = update available, {icons.success} = up to date
      </text>
      <FuzzySelect
        onBack={onBack}
        items={items}
        onSelect={(value) => {
          const pkg = packages.find((entry) => entry.name === value);

          if (pkg) onSelectPackage(pkg);
        }}
      />
    </box>
  );
};

export { PackageUpgradeVersionView };
