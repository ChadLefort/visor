import { useApp } from '@visor/cli-shared/app/context';
import { useLiveDashboard } from '@visor/cli-shared/chat/backend/live';
import { needRow } from '@visor/cli-shared/chat/needs/need-row';
import { useWork } from '@visor/cli-shared/features/work/useWork';
import { useOpenLink, useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { itemNeed, needsNow } from '@visor/shared/needs-you/listed-needs';
import { NEEDS_YOU_SHOWN, needsYouItems } from '@visor/shared/needs-you/needs-you';

const waitingChats = (dashboard: Dashboard | undefined) =>
  dashboard ? needsNow(dashboard, Date.now()).waiting : [];

const useNeeds = (chats: readonly Ticket[]) => {
  const { jira } = useApp().definition;
  const { says, ...work } = useWork();

  return {
    needs: needsYouItems({
      ...work,
      board: jira?.board ?? DEFAULT_JIRA_BOARD,
      shown: new Set(chats.map(({ key }) => key)),
    }),
    says,
  };
};

const folded = (rows: PageRow[]): PageRow[] => {
  const rest = rows.slice(NEEDS_YOU_SHOWN);

  return rest.length
    ? [
        ...rows.slice(0, NEEDS_YOU_SHOWN),
        { id: 'more needs', start: <Says text={`${rest.length} more`} />, rows: rest },
      ]
    : rows;
};

export const useNeedsGroup = (): RowGroup => {
  const { dashboard } = useLiveDashboard();
  const chats = waitingChats(dashboard);
  const { needs, says } = useNeeds(chats);
  const openLink = useOpenLink();
  const openView = useOpenView();

  const rows = [
    ...chats.map((chat) =>
      needRow(itemNeed(chat), () => openView({ name: 'chat', key: chat.key, fromMenu: true })),
    ),
    ...needs.map((need) =>
      needRow({ kind: 'need', id: need.id, need }, () => openLink(need.target)),
    ),
  ];

  return {
    id: 'needs',
    label: 'Needs you',
    icon: icons.flag,
    iconColor: 'warn',
    note: rows.length ? String(rows.length) : undefined,
    says: rows.length || says.length ? undefined : { text: 'Nothing needs you right now.' },
    rows: [...folded(rows), ...says.map((each) => ({ id: each.text, start: <Says {...each} /> }))],
  };
};
