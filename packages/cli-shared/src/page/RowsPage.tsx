import type { PaneMove } from '@visor/cli-shared/navigation/moves';

import { groupRows } from './groups';
import type { RowGroup } from './groups';
import { Page } from './Page';
import { RowList } from './RowList';

type RowsPageProps = {
  name: string;
  start?: string;
  groups: readonly RowGroup[];
  acts?: readonly PaneMove[];
  onBack: () => void;
};

export const RowsPage = ({ name, start, groups, acts, onBack }: RowsPageProps) => (
  <Page onBack={onBack}>
    <RowList name={name} start={start} rows={groupRows(groups)} acts={acts} />
  </Page>
);
