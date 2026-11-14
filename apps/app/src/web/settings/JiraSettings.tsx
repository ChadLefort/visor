import { useIsMutating } from '@tanstack/react-query';
import { boardWarnings, savedBoard } from '@visor/shared/jira-boards';
import { type JiraBoard, linkedProjectKeys, orList } from '@visor/shared/jira-panel';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { ChevronDown, RefreshCw, TriangleAlert } from 'lucide-react';
import { type FC, useState } from 'react';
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
} from '@/web/jira/board-queries';
import { PersonAvatar } from '@/web/jira/PersonAvatar';
import { WorkflowMapping } from '@/web/jira/WorkflowMapping';

import type { SectionProps } from './sections';
import './assets/jira-settings.css';

const Connection: FC = () => {
  const connection = useJiraConnection();
  const data = connection.data;

  return (
    <fieldset className="settings-section" data-setting-id="jira.connection">
      <legend>Connection</legend>
      <p className="settings-section-description">
        Visor uses the jira CLI's site and login, with your API token. Change them there.
      </p>
      {connection.error && <ErrorNotice>{errorText(connection.error)}</ErrorNotice>}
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

// Picking the default saves straight away, so it waits while the page has unsaved changes.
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
        selectedKey={current.id ?? null}
        isDisabled={disabled || unsaved || setDefault.isPending || !list.data}
        onSelectionChange={(key) => {
          if (typeof key === 'number' && key !== current.id)
            setDefault.mutate(key, {
              onError: (error) => toast.error("Couldn't change the default board", { error }),
            });
        }}
        data-setting-field
      >
        <Label>Default board</Label>
        <Button className="select-trigger">
          <SelectValue />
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
            : "What the Jira view opens with on a device that hasn't picked a board. Its columns set the workflow below."}
        </Text>
      </Select>
      {list.error && <ErrorNotice>{errorText(list.error)}</ErrorNotice>}
    </>
  );
};

// Map it is for the default board, so it puts the workflow back on that board.
const BoardSection: FC<SectionProps & { onMap: () => void }> = ({ onMap, ...props }) => {
  const { value } = props;
  const list = useBoardList();
  const refresh = useRefreshBoards();
  const keys = linkedProjectKeys([value.jiraBoard, ...(value.jiraBoards ?? [])]);

  const unmapped = boardWarnings(value.jiraBoard).flatMap((item) =>
    item.kind === 'unmapped' ? [item] : [],
  );

  return (
    <fieldset className="settings-section">
      <legend>Board</legend>
      <p className="settings-section-description">
        The board Visor follows unless a device picks its own, and the projects whose keys it links.
      </p>
      <DefaultBoard {...props} />
      <div className="field" data-setting-id="jira.projects">
        <span className="jira-settings-label" id="jira-project-keys">
          Project keys Visor links
        </span>
        <ul className="jira-project-keys" aria-labelledby="jira-project-keys">
          {keys.map((key) => (
            <li key={key} className="mono">
              {key}
            </li>
          ))}
        </ul>
        <span className="jira-settings-note">
          From the default board and the boards you've opened. Branches and pull request titles with
          these keys link their tickets, once Jira says the issue exists.
        </span>
      </div>
      <div className="jira-refresh" data-setting-id="jira.refresh">
        <span className="jira-settings-note">
          {list.data
            ? `Boards and columns read ${relativeTime(list.data.readAt)}.`
            : 'Reading boards…'}
        </span>
        <Button
          className="button"
          isDisabled={refresh.isPending || props.unsaved}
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
      {props.unsaved && (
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

// The default board or one opened on a device, so an opened board's guessed mapping can change
// without making it the default.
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
      selectedKey={mapped === value.jiraBoard ? DEFAULT_KEY : String(mapped.id)}
      onSelectionChange={(key) => onPick(key === DEFAULT_KEY ? null : Number(key))}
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
  /** The opened board being mapped, or null for the default. */
  picked: number | null;
  onPick: (id: number | null) => void;
};

// Maps the default board's columns, or another opened board's, which saves with the page.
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

/** Settings, Jira: the connection, the default board and the boards' workflow mappings. */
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
