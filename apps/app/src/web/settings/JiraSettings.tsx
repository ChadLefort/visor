import { useIsMutating } from '@tanstack/react-query';
import { boardWarnings, savedBoard } from '@visor/shared/jira/jira-boards';
import { linkedProjectKeys, orList } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { toast } from '@visor/ui/toasts/toast';
import { ChevronDown, RefreshCw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
} from 'react-aria-components';

import {
  BOARD_CHANGE_KEY,
  useBoardList,
  useDefaultBoard,
  useJiraConnection,
  useRefreshBoards,
} from '~/web/jira/board-queries';
import { PersonAvatar } from '~/web/jira/PersonAvatar';
import { WorkflowMapping } from '~/web/jira/WorkflowMapping';

import { JiraKeyProjects } from './JiraKeyProjects';
import type { SectionProps } from './sections';
import { InlineBone } from './SettingsBones';
import './assets/jira-settings.css';

const ConnectionBones: FC = () => (
  <dl className="jira-connection" {...skeleton('Loading the Jira connection')}>
    <div>
      <dt>Site</dt>
      <dd className="mono">
        <Bone width="22ch" className="settings-inline-bone" />
      </dd>
    </div>
    <div>
      <dt>Account</dt>
      <dd className="jira-connection-account">
        <Bone width={36} height={36} className="bone-round" />
        <span>
          <strong>
            <Bone width="12ch" className="settings-inline-bone" />
          </strong>
          <span>
            <Bone width="20ch" className="settings-inline-bone" />
          </span>
        </span>
        <span className="jira-connection-status">
          <span aria-hidden="true" />
          {/* Not a span, which the status draws as its dot. */}
          <i>
            <Bone width="9ch" className="settings-inline-bone" />
          </i>
        </span>
      </dd>
    </div>
  </dl>
);

const Connection: FC = () => {
  const connection = useJiraConnection();
  const data = connection.data;

  return (
    <fieldset className="settings-section" data-setting-id="jira.connection">
      <legend>Connection</legend>
      <p className="settings-section-description">
        Visor uses the jira CLI's site and login with your API token. Change them in the CLI.
      </p>
      {connection.error && <ErrorNotice>{errorText(connection.error)}</ErrorNotice>}
      {connection.isPending && <ConnectionBones />}
      {data && (
        <dl className="jira-connection">
          <div>
            <dt>Site</dt>
            <dd className="mono">{data.site ? new URL(data.site).host : 'Not set'}</dd>
          </div>
          <div>
            <dt>Account</dt>
            <dd className="jira-connection-account">
              {data.account && (
                <>
                  <PersonAvatar person={{ accountId: '', ...data.account }} size={36} />
                  <span>
                    <strong>{data.account.name}</strong>
                    {data.account.email && <span>{data.account.email}</span>}
                  </span>
                </>
              )}
              <span className="jira-connection-status" data-connected={data.connected || undefined}>
                <span aria-hidden="true" />
                {data.connected ? 'Connected' : 'Not connected'}
              </span>
            </dd>
          </div>
          {data.error && <p className="notice notice-warning">{data.error}</p>}
        </dl>
      )}
    </fieldset>
  );
};

const DefaultBoard: FC<SectionProps> = ({ value, unsaved, disabled }) => {
  const list = useBoardList();
  const setDefault = useDefaultBoard();
  const current = value.jiraBoard;

  return (
    <>
      <Select
        className="field"
        data-setting-id="jira.defaultBoard"
        placeholder="Pick a board"
        value={current.id ?? null}
        isDisabled={disabled || unsaved || setDefault.isPending || !list.data}
        onChange={(key) => {
          if (typeof key === 'number' && key !== current.id) {
            setDefault.mutate(key, {
              onError: (error) => toast.error("Couldn't change the default board", { error }),
            });
          }
        }}
        data-setting-field
      >
        <Label>Default board</Label>
        <Button className="select-trigger">
          {list.data ? <SelectValue /> : <Bone width="40%" />}
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <Popover className="popover">
          <ListBox items={list.data?.boards ?? []}>
            {(board) => (
              <ListBoxItem id={board.id} textValue={board.name}>
                <span className="option-label">{board.name}</span>
                {board.project && <span className="option-detail">{board.project.key}</span>}
              </ListBoxItem>
            )}
          </ListBox>
        </Popover>
        <Text slot="description">
          {unsaved
            ? 'Save or discard your changes first.'
            : "The board the Jira view opens on a device that hasn't picked one. Its columns set the workflow below."}
        </Text>
      </Select>
      {list.error && <ErrorNotice>{errorText(list.error)}</ErrorNotice>}
    </>
  );
};

const RefreshBoards: FC<{ unsaved: boolean }> = ({ unsaved }) => {
  const list = useBoardList();
  const refresh = useRefreshBoards();

  return (
    <>
      <div className="jira-refresh" data-setting-id="jira.refresh">
        <span className="jira-settings-note">
          Boards and columns read{' '}
          {list.data ? relativeTime(list.data.readAt) : <InlineBone chars={14} />}.
        </span>
        <Button
          className="button"
          isDisabled={refresh.isPending || unsaved}
          onPress={() => refresh.mutate()}
        >
          <RefreshCw
            size={16}
            aria-hidden="true"
            className={refresh.isPending ? 'spin' : undefined}
          />
          Refresh boards
        </Button>
      </div>
      {unsaved && (
        <p className="jira-settings-note">Save or discard your changes to refresh the boards.</p>
      )}
      {refresh.data?.failed && (
        <p className="notice notice-warning" role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>
            Jira didn't answer for {orList(refresh.data.failed)}, so{' '}
            {refresh.data.failed.length === 1 ? 'it keeps' : 'they keep'} the columns read before.
            Try again in a moment.
          </span>
        </p>
      )}
    </>
  );
};

const BoardSection: FC<SectionProps & { onMap: () => void }> = ({ onMap, ...props }) => {
  const { value } = props;
  const keys = linkedProjectKeys([value.jiraBoard, ...(value.jiraBoards ?? [])]);

  const unmapped = boardWarnings(value.jiraBoard).flatMap((item) =>
    item.kind === 'unmapped' ? [item] : [],
  );

  return (
    <fieldset className="settings-section">
      <legend>Board</legend>
      <p className="settings-section-description">
        The board Visor follows unless a device picks its own, the project keys it links, and the
        projects each key's tickets work in.
      </p>
      <p className="settings-section-description">
        A ticket follows its key's workflow, even when its project has its own.
      </p>
      <DefaultBoard {...props} />
      <JiraKeyProjects
        keys={keys}
        value={value}
        onChange={props.onChange}
        disabled={props.disabled}
      />
      <RefreshBoards unsaved={props.unsaved} />
      {unmapped.map((item) => (
        <p key={item.column} className="notice notice-warning" role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>
            {value.jiraBoard.name} has a new column, {item.column}, with no Visor stage.{' '}
            <a className="text-button" href="#jira-workflow" onClick={onMap}>
              Map it
            </a>
          </span>
        </p>
      ))}
    </fieldset>
  );
};

const DEFAULT_KEY = 'default';

type MappedBoardProps = {
  value: SectionProps['value'];
  mapped: JiraBoard;
  onPick: (id: number | null) => void;
};

const MappedBoard: FC<MappedBoardProps> = ({ value, mapped, onPick }) => {
  const others = value.jiraBoards ?? [];

  const items = [
    { key: DEFAULT_KEY, board: value.jiraBoard },
    ...others.map((board) => ({ key: String(board.id), board })),
  ];

  return (
    <Select
      className="field"
      data-setting-id="jira.mappedBoard"
      value={mapped === value.jiraBoard ? DEFAULT_KEY : String(mapped.id)}
      onChange={(key) => onPick(key === DEFAULT_KEY ? null : Number(key))}
      data-setting-field
    >
      <Label>Board to map</Label>
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox items={items}>
          {({ key, board }) => (
            <ListBoxItem id={key} textValue={board.name}>
              <span className="option-label">{board.name}</span>
              {key === DEFAULT_KEY && <span className="option-detail">Default</span>}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
      <Text slot="description">The default board, or another board opened on the Jira page.</Text>
    </Select>
  );
};

type WorkflowSectionProps = SectionProps & {
  picked: number | null;
  onPick: (id: number | null) => void;
};

const WorkflowSection: FC<WorkflowSectionProps> = ({
  value,
  onChange,
  disabled,
  picked,
  onPick,
}) => {
  // A board change saves settings under the mapping, so the mapping waits for it.
  const changing = useIsMutating({ mutationKey: BOARD_CHANGE_KEY }) > 0;
  const phone = useIsMobile();
  const mapped = savedBoard(value, picked) ?? value.jiraBoard;

  const change = (board: JiraBoard) =>
    mapped === value.jiraBoard
      ? onChange({ jiraBoard: board })
      : onChange({
          jiraBoards: (value.jiraBoards ?? []).map((item) => (item.id === board.id ? board : item)),
        });

  return (
    <fieldset className="settings-section" id="jira-workflow" data-setting-id="jiraBoard">
      <legend>Workflow for {mapped.name}</legend>
      <p className="settings-section-description">
        {phone ? 'Tap a status to move it.' : 'Drag each Jira status to the stage it means.'}
      </p>
      {Boolean(value.jiraBoards?.length) && (
        <MappedBoard value={value} mapped={mapped} onPick={onPick} />
      )}
      <WorkflowMapping board={mapped} disabled={disabled || changing} onChange={change} />
    </fieldset>
  );
};

export const JiraSettings: FC<SectionProps> = (props) => {
  const [picked, setPicked] = useState<number | null>(null);

  return (
    <>
      <Connection />
      <BoardSection {...props} onMap={() => setPicked(null)} />
      <WorkflowSection {...props} picked={picked} onPick={setPicked} />
    </>
  );
};
