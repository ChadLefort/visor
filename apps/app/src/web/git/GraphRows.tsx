import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { GitGraphRow, GitStatus, GitTarget } from '@visor/shared/git';
import { type ContextMenuSections, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { relativeTime } from '@visor/ui/display-time';
import { copyText } from '@visor/ui/useCopy';
import { Copy, GitCommitHorizontal, GripVertical } from 'lucide-react';
import { type CSSProperties, type FC, useEffect, useEffectEvent, useRef } from 'react';
import {
  Button,
  Collection,
  GridList,
  GridListItem,
  GridListLoadMoreItem,
  ListLayout,
  useDragAndDrop,
  Virtualizer,
} from 'react-aria-components';

import { PhotoAvatar } from '@/web/shared/PhotoAvatar';

import type { GitActions } from './git-actions';
import { type GraphFilters, graphQuery, graphStartsOver } from './git-api';
import { LANE_WIDTH } from './graph-cell';
import { COMMIT_TYPE, GraphDropsContext, joinCommit, reorderCommit } from './graph-drops';
import { GraphCell } from './GraphCell';
import { RowPills } from './Pill';

const DAY = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

/** The panel's two-line rows, or the Graph tab's one-line table rows. */
export type GraphVariant = 'panel' | 'table';

const ROW_HEIGHT: Record<GraphVariant, number> = { panel: 58, table: 40 };

/** Lanes each variant asks the server for; past them, lines fold into "+N". */
const LANE_CAP: Record<GraphVariant, number> = { panel: 6, table: 16 };

const useGraphPages = (
  target: GitTarget,
  filters: GraphFilters,
  head: string | null | undefined,
) => {
  const client = useQueryClient();
  const options = graphQuery(target, filters);
  const graph = useInfiniteQuery(options);
  const shown = useRef(head);
  const startOver = useEffectEvent(() => client.resetQueries({ queryKey: options.queryKey }));

  // A commit, here or by an agent, moves HEAD, and the history it drew is out of date.
  useEffect(() => {
    if (shown.current !== undefined && shown.current !== head) void startOver();

    shown.current = head;
  }, [head]);

  const pages = graph.data?.pages ?? [];

  const { error } = graph;

  // A cursor the server no longer knows, or refs that moved, means the graph starts again.
  useEffect(() => {
    if (graphStartsOver(error)) void startOver();
  }, [error]);

  return {
    graph,
    rows: pages.flatMap((page) => page.rows),
    lanes: Math.max(1, ...pages.map((page) => page.lanes)),
    hidden: Math.max(0, ...pages.map((page) => page.hidden)),
  };
};

const useCommitDrags = (
  rows: readonly GitGraphRow[],
  status: GitStatus | undefined,
  actions: GitActions | undefined,
) => {
  const dragging = useRef<string>(undefined);
  const own = (id: unknown) => rows.some((row) => row.id === id && row.own);

  return useDragAndDrop<GitGraphRow>({
    isDisabled: !status || !actions,
    getItems: (keys) =>
      [...keys].map((key) => ({
        [COMMIT_TYPE]: String(key),
        'text/plain': String(key).slice(0, 7),
      })),
    onDragStart: ({ keys }) => {
      dragging.current = String([...keys][0]);
    },
    onDragEnd: () => {
      dragging.current = undefined;
    },
    acceptedDragTypes: [COMMIT_TYPE],
    getDropOperation: (target) =>
      target.type === 'item' && own(target.key) && own(dragging.current) ? 'move' : 'cancel',
    onReorder: ({ keys, target }) => {
      const moved = String([...keys][0]);

      const action =
        status && target.dropPosition !== 'on'
          ? reorderCommit(rows, status, moved, String(target.key), target.dropPosition)
          : undefined;

      if (action) void actions?.run(action);
    },
    onItemDrop: ({ target }) => {
      const moved = dragging.current;
      const into = String(target.key);

      if (!status || !moved || target.dropPosition !== 'on' || moved === into) return;

      const squash = joinCommit(rows, status, moved, into, 'squash');
      const fixup = joinCommit(rows, status, moved, into, 'fixup');

      if (squash && fixup)
        actions?.choose({
          title: 'Join these commits',
          options: [
            { label: 'Squash, keeping both messages', action: squash },
            { label: 'Fix up, keeping only its message', action: fixup },
          ],
        });
    },
  });
};

type GraphRowProps = { row: GitGraphRow; lanes: number; variant: GraphVariant };

const PanelRow: FC<GraphRowProps> = ({ row, lanes }) => (
  <>
    <GraphCell row={row} lanes={lanes} height={ROW_HEIGHT.panel} />
    <div className="git-graph-text">
      <span className="git-graph-subject">
        <span className="git-graph-title">{row.subject}</span>
      </span>
      <span className="git-graph-meta">
        <RowPills pills={row.pills} />
        <PhotoAvatar name={row.author.name} size={16} />
        <span className="git-graph-name">{row.author.name}</span>
        <span>·</span>
        <time dateTime={row.date}>{relativeTime(row.date)}</time>
        <span>·</span>
        <span className="mono">{row.short}</span>
      </span>
    </div>
  </>
);

const TableRow: FC<GraphRowProps> = ({ row, lanes }) => (
  <>
    <GraphCell row={row} lanes={lanes} height={ROW_HEIGHT.table} />
    <span className="git-graph-subject">
      <RowPills pills={row.pills} />
      <span className="git-graph-title">{row.subject}</span>
    </span>
    <span className="git-graph-author">
      <PhotoAvatar name={row.author.name} size={16} />
      <span className="git-graph-name">{row.author.name}</span>
    </span>
    <time dateTime={row.date}>{DAY.format(new Date(row.date))}</time>
    <span className="mono">{row.short}</span>
  </>
);

const rowMenu = (row: GitGraphRow, onOpen: (row: GitGraphRow) => void): ContextMenuSections => [
  [
    { id: 'open', label: 'Open commit', icon: GitCommitHorizontal, onAction: () => onOpen(row) },
    { id: 'copy', label: 'Copy SHA', icon: Copy, onAction: () => void copyText(row.id) },
  ],
];

type GraphRowsProps = {
  target: GitTarget;
  filters: GraphFilters;
  variant: GraphVariant;
  label: string;
  selected?: string;
  onOpen: (row: GitGraphRow) => void;
  /** With these, pills and the branch's own commits take drops. */
  status?: GitStatus;
  actions?: GitActions;
};

/** The commit graph, a page at a time as it scrolls, with only the rows in view drawn. */
export const GraphRows: FC<GraphRowsProps> = ({
  target,
  variant,
  label,
  selected,
  onOpen,
  status,
  actions,
  ...props
}) => {
  const filters = { ...props.filters, lanes: LANE_CAP[variant] };
  const { graph, rows, lanes, hidden } = useGraphPages(target, filters, status?.head);
  const { dragAndDropHooks } = useCommitDrags(rows, status, actions);
  const Row = variant === 'panel' ? PanelRow : TableRow;
  const drops = status && actions ? { status, actions } : undefined;
  const openMenu = useContextMenu();

  return (
    <GraphDropsContext value={drops}>
      <div
        className="git-graph"
        data-variant={variant}
        style={{ '--git-graph-width': `${lanes * LANE_WIDTH}px` } as CSSProperties}
      >
        {hidden > 0 && (
          <p className="git-graph-overflow">
            +{hidden} {hidden === 1 ? 'branch' : 'branches'} folded into the last lane
          </p>
        )}
        <Virtualizer layout={ListLayout} layoutOptions={{ rowHeight: ROW_HEIGHT[variant] }}>
          <GridList
            aria-label={label}
            className="git-graph-rows"
            onAction={(key) => {
              const row = rows.find((item) => item.id === key);

              if (row) onOpen(row);
            }}
            dragAndDropHooks={dragAndDropHooks}
            renderEmptyState={() => (graph.isPending ? 'Reading the history…' : 'No commits')}
          >
            <Collection items={rows}>
              {(row) => (
                <GridListItem
                  id={row.id}
                  textValue={row.subject}
                  className="git-graph-row"
                  data-current={row.id === selected || undefined}
                  data-context-menu
                  onContextMenu={(event) => openMenu?.(event, rowMenu(row, onOpen))}
                >
                  <Button
                    slot="drag"
                    className="git-drag"
                    aria-label={`Move ${row.short}`}
                    isDisabled={!drops}
                  >
                    <GripVertical size={12} />
                  </Button>
                  <Row row={row} lanes={lanes} variant={variant} />
                </GridListItem>
              )}
            </Collection>
            <GridListLoadMoreItem
              onLoadMore={
                graph.hasNextPage && !graph.isError
                  ? () => void graph.fetchNextPage({ cancelRefetch: false })
                  : undefined
              }
              isLoading={graph.isFetchingNextPage}
            />
          </GridList>
        </Virtualizer>
      </div>
    </GraphDropsContext>
  );
};
