import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';
import { paint, useHex } from '@visor/cli-shared/theme/colors';

import { useApp } from './context';
import { sectionEntries } from './sections';

export const useEntryRows = (section: string): PageRow[] => {
  const hex = useHex();
  const openView = useOpenView();
  const { views } = useApp().definition;

  return sectionEntries(views, section).map(({ label, icon, iconColor, view }) => ({
    id: view.name,
    start: <RowName icon={icon} color={paint(hex, iconColor)} label={label} />,
    run: () => openView(view),
  }));
};

type SectionPageProps = { section: string; onBack: () => void };

export const SectionPage = ({ section, onBack }: SectionPageProps) => {
  const { sections } = useApp().definition;
  const { label = '', hint } = sections.flat().find(({ id }) => id === section) ?? {};
  const rows = useEntryRows(section);

  return (
    <RowsPage name={section} groups={[{ id: section, label, note: hint, rows }]} onBack={onBack} />
  );
};
