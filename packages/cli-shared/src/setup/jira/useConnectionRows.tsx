import { useRun } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { usePageStore } from '@visor/cli-shared/page/store';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { closePopup, showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { JiraConnection } from '@visor/shared/jira/jira-boards';
import { JIRA_LOGIN_COPY } from '@visor/shared/jira/jira-login';
import { JIRA_DISCONNECTED } from '@visor/shared/jira/my-tickets';

import { saysRow } from '../frame/rows';
import { JiraLogin, useSaveJiraLogin } from './JiraLogin';

const HOW = 'Press Enter on it to add your Jira address, email and an API token.';

const whoOf = ({ site, account }: JiraConnection) =>
  [site && URL.canParse(site) && new URL(site).host, account?.name].filter(Boolean).join(' · ');

export const useConnectionRows = (connection?: JiraConnection): PageRow[] => {
  const hex = useHex();
  const run = useRun();
  const { pick } = usePageStore().getState();
  const save = useSaveJiraLogin();
  const connected = connection?.connected ?? false;
  const login = connection?.login;

  const onSaved = () => {
    closePopup();
    pick('jira', 'board');
  };

  const disconnect = () =>
    showPopup(
      <Ask
        title={JIRA_LOGIN_COPY.disconnectAsk}
        body={JIRA_LOGIN_COPY.disconnectAbout}
        yes={JIRA_LOGIN_COPY.disconnect}
        danger
        onYes={() => run(() => save({ remove: true }))}
      />,
    );

  const row: PageRow = {
    id: 'connection',
    does: login?.tokenSet ? 'Change' : JIRA_LOGIN_COPY.connect,
    start:
      connection && connected ? (
        <RowName
          icon={icons.checkmark}
          color={hex.success}
          label="Connected to Jira"
          rest={whoOf(connection)}
        />
      ) : (
        <RowName icon={icons.warning} color={hex.warn} label={JIRA_DISCONNECTED.title} />
      ),
    run: () => showPopup(<JiraLogin login={login} onSaved={onSaved} />),
    moves: login?.tokenSet
      ? [{ key: 'x', label: JIRA_LOGIN_COPY.disconnect, run: disconnect }]
      : undefined,
  };

  return connected
    ? [row]
    : [
        row,
        { ...saysRow('connection', (login?.tokenSet && connection?.error) || HOW), under: true },
      ];
};
