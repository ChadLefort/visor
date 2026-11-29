import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

const getPackageUpdateIconColor = (hex: CliColors, isFocused: boolean, hasUpdate: boolean) => {
  if (isFocused) return hex.primary;

  return hasUpdate ? hex.warn : hex.success;
};

const getPackageItemTextColor = (hex: CliColors, isFocused: boolean) =>
  isFocused ? hex.primary : hex.text;

const getPackageItemMutedColor = (hex: CliColors, isFocused: boolean) =>
  isFocused ? hex.primary : hex.muted;

const getPackageItemSecondaryColor = (hex: CliColors, isFocused: boolean) =>
  isFocused ? hex.primary : hex.secondary;

const getPackageItemSuccessColor = (hex: CliColors, isFocused: boolean) =>
  isFocused ? hex.primary : hex.success;

export const PackageSelectItemLabel = ({
  packageName,
  currentVersion,
  latestVersion,
  isFocused,
}: {
  packageName: string;
  currentVersion: string;
  latestVersion?: string;
  isFocused: boolean;
}) => {
  const hex = useHex();

  const active = usePaneFocused();
  const hasUpdate = Boolean(latestVersion);
  const lit = isFocused && active;

  return (
    <box flexDirection="row" gap={2}>
      <text fg={getPackageUpdateIconColor(hex, lit, hasUpdate)}>
        {hasUpdate ? icons.upgrade : icons.success}
      </text>
      <text fg={getPackageItemTextColor(hex, lit)}>{packageName}</text>
      <text fg={getPackageItemMutedColor(hex, lit)}>{currentVersion}</text>
      {hasUpdate ? <text fg={getPackageItemSecondaryColor(hex, lit)}>{icons.arrow}</text> : null}
      {hasUpdate ? <text fg={getPackageItemSuccessColor(hex, lit)}>{latestVersion}</text> : null}
    </box>
  );
};
