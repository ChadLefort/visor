import { useApp } from '@visor/cli-shared/app/context';
import { sectionEntries, sharedSections } from '@visor/cli-shared/app/sections';
import type { ViewParams } from '@visor/cli-shared/app/view';
import { useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import { RowName } from '@visor/cli-shared/page/RowName';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { ThemeList } from '@visor/cli-shared/theme/ThemeList';
import { useEffect } from 'react';

import { FreshInstall } from './fresh/FreshInstall';
import { useJob } from './job/job';
import { jobGroup } from './job/job-group';
import { PackageList } from './packages/PackageList';
import { usePortGroup } from './ports/usePortGroup';

const useMoreRows = () => {
  const hex = useHex();
  const openView = useOpenView();
  const { views } = useApp().definition;
  const theme = useThemeStore((state) => currentTheme(state.appearance).name);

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
    ...sectionEntries(views, sharedSections.tools.id).map(({ label, icon, iconColor, view }) => ({
      id: view.name,
      start: <RowName icon={icon} color={paint(hex, iconColor)} label={label} />,
      run: () => openView(view),
    })),
  ];
};

type ToolsPageProps = ViewParams['tools'] & { onBack: () => void };

export const ToolsPage = ({ open, onBack }: ToolsPageProps) => {
  const ports = usePortGroup();
  const more = useMoreRows();
  const job = useJob();

  useEffect(() => {
    if (open === 'upgrade') showPopup(<PackageList />);
  }, [open]);

  return (
    <RowsPage
      name="tools"
      groups={[
        ports.group,
        { id: 'more', label: 'More', rows: more },
        ...(job ? [jobGroup(job)] : []),
      ]}
      acts={[{ key: 'r', label: 'Refresh', run: () => void ports.refresh() }]}
      onBack={onBack}
    />
  );
};
