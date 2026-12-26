import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useProjects } from '@visor/cli-shared/chat/backend/live';
import { useReadQuery } from '@visor/cli-shared/chat/backend/useRead';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { JiraConnectionSchema } from '@visor/shared/jira/jira-boards';
import type { JiraConnection } from '@visor/shared/jira/jira-boards';
import { linkedProjectKeys } from '@visor/shared/jira/jira-panel';
import { JIRA_SETUP_COPY, jiraReady, keyProjectsNote } from '@visor/shared/jira/jira-setup';
import { JIRA_DISCONNECTED } from '@visor/shared/jira/my-tickets';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { ONWARD_COPY } from '@visor/shared/setup/steps';
import { SHARING_STATES } from '@visor/shared/sharing/sharing';
import * as z from 'zod/mini';

import { JIRA_SETTINGS_KEY } from '../client/query-keys';
import { useReadAgain, useSaveSettings } from '../flow/settings';
import type { StepProps } from '../flow/useSetupFlow';
import { CHECK_AGAIN, checkingRow, saysRow } from '../frame/rows';
import { StepPage } from '../frame/StepPage';
import { SwitchRow } from '../frame/SwitchRow';
import { BoardPicker } from './BoardPicker';
import { KeyProjects } from './KeyProjects';

const whoOf = ({ site, account }: JiraConnection) =>
  [site && URL.canParse(site) && new URL(site).host, account?.name].filter(Boolean).join(' · ');

const JIRA_SETTINGS = '/settings/jira';

const SharedAtSchema = z.object({ state: z.enum(SHARING_STATES), url: z.optional(z.string()) });

const useWhereToMove = () => {
  const { chats, setup } = useApp();

  const { data: sharing, isPending } = useReadQuery({
    path: API_PATHS.sharing,
    schema: SharedAtSchema,
    wanted: !setup.hasApp,
  });

  const shared = sharing?.state === 'advertising' ? sharing.url : undefined;

  const { data: local } = useQuery({
    queryKey: JIRA_SETTINGS_KEY,
    queryFn: () => chats.address(JIRA_SETTINGS),
    enabled: !setup.hasApp && !setup.overSsh,
  });

  if (setup.hasApp) return 'The Visor app can move them, in Settings, Jira.';

  if (isPending) return '';

  const address = shared ? new URL(JIRA_SETTINGS, shared).href : local;

  if (address) return `You can move them in your browser:\n${address}`;

  return setup.overSsh
    ? 'To move them in your browser, turn on sharing with: visor durable share'
    : '';
};

const useBoardRows = ({ settings }: StepProps['flow']): PageRow[] => {
  const hex = useHex();
  const run = useRun();
  const save = useSaveSettings();
  const projects = useProjects();
  const whereToMove = useWhereToMove();
  const { jiraBoard: board, jiraEnabled, jiraProjects = {} } = settings;
  const picked = board.id !== undefined;
  const ready = jiraReady(board);

  const boardRow: PageRow = {
    id: 'board',
    does: picked ? 'Change' : 'Choose',
    start: (
      <RowName
        icon={icons.jira}
        color={hex.blue}
        label="Board"
        rest={picked ? board.name : 'Choose the one Visor follows'}
      />
    ),
    run: () => showPopup(<BoardPicker chosen={board.id} />),
  };

  if (!picked) return [boardRow, saysRow('board', JIRA_SETUP_COPY.board)];

  const keyRows = linkedProjectKeys([board]).flatMap((key): PageRow[] => {
    const linked = jiraProjects[key] ?? [];
    const note = keyProjectsNote(linked, projects);

    return [
      {
        id: `key ${key}`,
        does: 'Choose',
        start: (
          <RowName
            icon={icons.folder}
            color={hex.warn}
            label={`${key} tickets work in`}
            rest={linked.map(repositoryName).join(', ') || 'no project yet'}
          />
        ),
        run: () => showPopup(<KeyProjects projectKey={key} />),
      },
      ...(note ? [{ ...saysRow(key, note), under: true }] : []),
    ];
  });

  return [
    boardRow,
    {
      ...saysRow('mapping', `${JIRA_SETUP_COPY.mapping} ${whereToMove}`),
      under: true,
    },
    ...keyRows,
    ...(ready.intake
      ? [
          {
            id: 'intake',
            gap: 1,
            does: jiraEnabled ? 'Turn off' : 'Turn on',
            start: <SwitchRow label={JIRA_SETUP_COPY.intake} on={jiraEnabled} />,
            run: () => run(() => save({ jiraEnabled: !jiraEnabled })),
          },
        ]
      : []),
    { ...saysRow('ready', `${ready.intake ?? ready.waiting}.`.replace(/\.\.$/, '.')), under: true },
  ];
};

export const JiraStep = ({ flow }: StepProps) => {
  const hex = useHex();
  const { chats } = useApp();
  const run = useRun();
  const readAgain = useReadAgain();
  const picked = flow.settings.jiraBoard.id !== undefined;
  const boardRows = useBoardRows(flow);

  const { data, isPending } = useReadQuery({
    path: API_PATHS.jiraConnection,
    schema: JiraConnectionSchema,
  });

  const check = async () => {
    await chats.post(API_PATHS.refreshSetup, {}, z.unknown());
    await readAgain(API_PATHS.jiraConnection, API_PATHS.jiraBoards, API_PATHS.sharing);
  };

  const connected: PageRow[] = data?.connected
    ? [
        {
          id: 'connection',
          start: (
            <RowName
              icon={icons.checkmark}
              color={hex.success}
              label="Connected to Jira"
              rest={whoOf(data)}
            />
          ),
        },
        ...boardRows,
      ]
    : [
        {
          id: 'connection',
          does: 'Check again',
          start: <RowName icon={icons.warning} color={hex.warn} label={JIRA_DISCONNECTED.title} />,
          run: () => run(check),
        },
        { ...saysRow('connection', JIRA_DISCONNECTED.about), under: true },
      ];

  return (
    <StepPage
      flow={flow}
      start={data?.connected && !picked ? 'board' : undefined}
      rows={isPending ? [checkingRow('Checking Jira')] : connected}
      acts={[{ ...CHECK_AGAIN, run: () => run(check) }]}
      onward={[
        { label: picked ? ONWARD_COPY.next : (flow.step.skip ?? ONWARD_COPY.next), run: flow.next },
      ]}
    />
  );
};
