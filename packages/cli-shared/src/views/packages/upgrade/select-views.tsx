import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import { getVersionBumpLabel } from '@visor/cli-shared/features/packages/api';
import type { InstalledPackage, OutdatedInfo } from '@visor/cli-shared/features/packages/api';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export type PackageWithStatus = InstalledPackage & {
  outdated?: OutdatedInfo;
};

const PackageLabel = ({ pkg, isFocused }: { pkg: PackageWithStatus; isFocused: boolean }) => {
  const hex = useHex();

  const active = usePaneFocused();
  const latest = pkg.outdated?.latest;
  const tone = (color: string) => (isFocused && active ? hex.primary : color);

  return (
    <box flexDirection="row" gap={2}>
      <text fg={tone(latest ? hex.warn : hex.success)}>
        {latest ? icons.upgrade : icons.success}
      </text>
      <text fg={tone(hex.text)}>{pkg.name}</text>
      <text fg={tone(hex.muted)}>{pkg.current}</text>
      {latest ? <text fg={tone(hex.secondary)}>{icons.arrow}</text> : null}
      {latest ? <text fg={tone(hex.success)}>{latest}</text> : null}
    </box>
  );
};

export const PackageSelect = ({
  packages,
  onBack,
  onSelect,
}: {
  packages: PackageWithStatus[];
  onBack: () => void;
  onSelect: (pkg: PackageWithStatus) => void;
}) => {
  const hex = useHex();

  const items = packages.map((pkg) => ({
    label: pkg.outdated
      ? `${pkg.name}@${pkg.current} ${pkg.outdated.latest}`
      : `${pkg.name}@${pkg.current}`,
    value: pkg.name,
    renderLabel: (isFocused: boolean) => <PackageLabel pkg={pkg} isFocused={isFocused} />,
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

          if (pkg) onSelect(pkg);
        }}
      />
    </box>
  );
};

const bumpIcon = (bump: string) => {
  if (bump === 'major') return icons.bolt;

  if (bump === 'minor') return icons.upgrade;

  return icons.success;
};

export const VersionSelect = ({
  pkg,
  versions,
  onBack,
  onSelect,
}: {
  pkg: PackageWithStatus;
  versions: string[];
  onBack: () => void;
  onSelect: (version: string) => void;
}) => {
  const items = versions.map((version) => {
    const bump = getVersionBumpLabel(pkg.current, version);

    return { label: `${version}  (${bump})`, value: version, icon: bumpIcon(bump) };
  });

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <SuccessMessage message={`Selected: ${pkg.name}@${pkg.current}`} />
      <Header icon={null} title="Select target version:" />
      <FuzzySelect onBack={onBack} items={items} onSelect={onSelect} />
    </box>
  );
};
