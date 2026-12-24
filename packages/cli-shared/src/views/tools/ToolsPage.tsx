import { useApp } from '@visor/cli-shared/app/context';
import { useEntryRows } from '@visor/cli-shared/app/entries';
import { sharedSections } from '@visor/cli-shared/app/sections';
import type { ViewParams } from '@visor/cli-shared/app/view';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';
import { usePopupOnArrival } from '@visor/cli-shared/page/usePopupOnArrival';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useSaveSettings } from '@visor/cli-shared/setup/flow/settings';
import { useThemeStore } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { ThemeList } from '@visor/cli-shared/theme/ThemeList';
import { DEFAULT_APPEARANCE, themeChoiceName } from '@visor/shared/appearance/themes';

import { FreshInstall } from './fresh/FreshInstall';
import { useJob } from './job/job';
import { jobGroup } from './job/job-group';
import { PackageList } from './packages/PackageList';
import { usePortGroup } from './ports/usePortGroup';

const useRerunRow = () => {
  const hex = useHex();
  const run = useRun();
  const { initialView } = useApp();
  const save = useSaveSettings();

  if (initialView) return [];

  return [
    {
      id: 'setup',
      start: (
        <RowName
          icon={icons.rocket}
          color={hex.primary}
          label="Run setup again"
          rest="With everything you chose still in place"
        />
      ),
      run: () => run(() => save({ setupComplete: false, setupRerun: true })),
    },
  ];
};

const useMoreRows = () => {
  const hex = useHex();
  const entries = useEntryRows(sharedSections.tools.id);
  const rerun = useRerunRow();

  const theme = useThemeStore(({ appearance }) =>
    themeChoiceName(appearance ?? DEFAULT_APPEARANCE),
  );

  return [
    {
      id: 'upgrade',
      start: (
        <RowName
          icon={icons.upgrade}
          color={hex.success}
          label="Upgrade a package"
          rest="Read what changed and pick a version"
        />
      ),
      run: () => showPopup(<PackageList />),
    },
    {
      id: 'fresh',
      start: (
        <RowName
          icon={icons.package}
          color={hex.warn}
          label="Fresh install"
          rest="Delete node_modules and install again"
        />
      ),
      run: () => showPopup(<FreshInstall />),
    },
    {
      id: 'theme',
      start: <RowName icon={icons.palette} color={hex.purple} label="Theme" rest={theme} />,
      run: () => showPopup(<ThemeList />),
    },
    ...rerun,
    ...entries,
  ];
};

type ToolsPageProps = ViewParams['tools'] & { onBack: () => void };

export const ToolsPage = ({ open, onBack }: ToolsPageProps) => {
  const ports = usePortGroup();
  const more = useMoreRows();
  const job = useJob();

  usePopupOnArrival(open === 'upgrade' && <PackageList />);

  return (
    <RowsPage
      name="tools"
      groups={[
        ports.group,
        { id: 'more', label: 'More', icon: icons.more, iconColor: 'secondary', rows: more },
        ...(job ? [jobGroup(job)] : []),
      ]}
      acts={[{ key: 'r', label: 'Refresh', run: () => void ports.refresh() }]}
      onBack={onBack}
    />
  );
};
