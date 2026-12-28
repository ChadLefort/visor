import { pressMove } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { ChatLayout } from '../screen/layout';
import { useChat, useChatStore } from '../screen/store';
import { dockOpens, rowButtons } from './dock-list';
import type { DockList, DockRow } from './dock-list';
import { DockRows } from './DockRows';
import { DockButton, DockFrame, DockSection } from './DockSection';

type DockListViewProps = {
  list: DockList;
  current?: DockRow;
  holds: boolean;
  keyed: boolean;
  layout: ChatLayout;
};

export const DockListView = ({ list, current, holds, keyed, layout }: DockListViewProps) => {
  const hex = useHex();
  const store = useChatStore();
  const chosen = useChat((state) => state.folds[list.id]);
  const inDock = useChat((state) => state.pane === 'dock');
  const lit = useChat((state) => state.pane === 'dock' && !state.overlay);
  const { tall, roomy, columnWidth } = layout;
  const open = (inDock && holds) || dockOpens(list.open, tall, chosen);
  const { title, detail, alert, icon, tone, note, notice, problem, button } = list;

  const toggle = () => {
    const { fold, write } = store.getState();

    fold({ [list.id]: !open });

    if (open && inDock) write();
  };

  const openRow = (row: DockRow) => {
    const { focus, select } = store.getState();

    focus('dock');
    select('dock', row.id);

    if (!rowButtons(row).length) pressMove(row.moves, 'enter');
  };

  const rows = (
    <DockRows
      list={list}
      selected={lit && holds ? current?.id : undefined}
      shown={list.long ? layout.dockRows : Math.min(5, layout.dockRows)}
      width={columnWidth}
      onPress={openRow}
    />
  );

  if (!title) return <DockFrame>{rows}</DockFrame>;

  return (
    <DockSection
      {...{ title, detail, alert, icon, tone, open }}
      button={
        button && (
          <DockButton label={button.label} keyed={keyed} held={button.held} onPress={button.run} />
        )
      }
      onToggle={toggle}
    >
      {note && roomy && (
        <text fg={hex.muted} paddingLeft={2} wrapMode="word">
          {note}
        </text>
      )}
      {notice && (
        <text fg={hex.muted} paddingLeft={2} wrapMode="word">
          {notice}
        </text>
      )}
      {problem && (
        <text fg={hex.error} paddingLeft={2} wrapMode="word">
          {problem}
        </text>
      )}
      {rows}
    </DockSection>
  );
};
