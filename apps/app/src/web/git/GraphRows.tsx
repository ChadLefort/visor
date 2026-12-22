import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GitGraphRow, GitStatus, GitTarget } from '@visor/shared/git/git';
import { joinDrops, reorderCommit, rowDrops } from '@visor/shared/git/graph-drops';
import type { Dragged } from '@visor/shared/git/graph-drops';
import { errorText } from '@visor/ui/api';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { GripVertical } from 'lucide-react';
import { lazy, Suspense, use, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';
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

import { askVisor } from './ask-visor';
import { AuthorAvatar } from './AuthorAvatar';
import { CompareWithWorkingTree } from './compare-context';
import type { GitActions } from './git-actions';
import { graphQuery, graphStartsOver } from './git-api';
import type { GraphFilters } from './git-api';
import { GraphRowBones } from './GitSkeletons';
import { LANE_WIDTH } from './graph-cell';
import { COMMIT_TYPE, GraphContext, pointOf } from './graph-context';
import type { GraphContextValue, GraphFocus } from './graph-context';
import { commitMenu } from './graph-menus';
import { useGraphOffers } from './graph-offers';
import type { PopoverState } from './graph-offers';
import { ROW_HEIGHT, variantFilters } from './graph-variant';
import type { GraphVariant } from './graph-variant';
import { GraphCell } from './GraphCell';
import { RowPills } from './Pill';

const GraphActionPopover = lazy(() =>
  import('./GraphActionPopover').then(({ GraphActionPopover }) => ({
    default: GraphActionPopover,
  })),
);

const DropPopover: FC<{ state: PopoverState | undefined }> = ({ state }) =>
  state ? (
    <Suspense>
      <GraphActionPopover state={state} />
    </Suspense>
  ) : null;

const DAY = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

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

  useEffect(() => {
    if (shown.current !== undefined && shown.current !== head) void startOver();

    shown.current = head;
  }, [head]);

  const pages = graph.data?.pages ?? [];

  const { error } = graph;

  useEffect(() => {
    if (graphStartsOver(error)) void startOver();
  }, [error]);

  return {
    graph,
    search: pages[0]?.search,
    rows: pages.flatMap((page) => page.rows),
    lanes: Math.max(1, ...pages.map((page) => page.lanes)),
    hidden: Math.max(0, ...pages.map((page) => page.hidden)),
  };
};

const shortOf = (rows: readonly GitGraphRow[], id: string) =>
  rows.find((row) => row.id === id)?.short ?? shortCommit(id);

const rowElement = (container: HTMLElement | null, key: unknown) =>
  container?.querySelector(`.git-graph-row[data-key="${CSS.escape(String(key))}"]`) ?? null;

const branchDropsFor = (
  rows: readonly GitGraphRow[],
  graph: GraphContextValue | undefined,
  moving: string | undefined,
  into: string,
) => {
  const from = rows.find((row) => row.id === moving);
  const target = rows.find((row) => row.id === into);

  return from && target && graph
    ? rowDrops(from, target, graph.status)
    : { title: '', options: [] };
};

const commitDropOffer = (
  rows: readonly GitGraphRow[],
  graph: GraphContextValue,
  moving: string,
  into: string,
) => {
  const joins = joinDrops(rows, graph.status, moving, into);
  const branches = branchDropsFor(rows, graph, moving, into);
  const options = [...branches.options, ...joins];

  if (!options.length) return undefined;

  return {
    title: branches.options.length
      ? branches.title
      : `Join ${shortOf(rows, moving)} into ${shortOf(rows, into)}`,
    options,
  };
};

const CommitDragPreview: FC<{ row?: GitGraphRow }> = ({ row }) => (
  <span className="git-drag-preview">
    <span className="mono">{row?.short}</span> {row?.subject}
  </span>
);

const useCommitDrags = (
  rows: readonly GitGraphRow[],
  graph: GraphContextValue | undefined,
  list: RefObject<HTMLDivElement | null>,
) => {
  const own = (id: unknown) => rows.some((row) => row.id === id && row.own);
  const moving = graph?.dragging?.type === 'commit' ? graph.dragging.id : undefined;

  return useDragAndDrop<GitGraphRow>({
    isDisabled: !graph,
    getItems: (keys) =>
      [...keys].map((key) => ({
        [COMMIT_TYPE]: String(key),
        'text/plain': shortOf(rows, String(key)),
      })),
    renderDragPreview: (items) => (
      <CommitDragPreview row={rows.find((each) => each.id === items[0]?.[COMMIT_TYPE])} />
    ),
    onDragStart: ({ keys }) => {
      const id = String([...keys][0]);

      graph?.setDragging({ type: 'commit', id, short: shortOf(rows, id) });
    },
    onDragEnd: () => graph?.setDragging(undefined),
    acceptedDragTypes: [COMMIT_TYPE],
    getDropOperation: (target) =>
      target.type === 'item' &&
      target.key !== moving &&
      ((own(target.key) && own(moving)) ||
        (target.dropPosition === 'on' &&
          branchDropsFor(rows, graph, moving, String(target.key)).options.length > 0))
        ? 'move'
        : 'cancel',
    onReorder: ({ keys, target }) => {
      const moved = String([...keys][0]);

      const action =
        graph && target.dropPosition !== 'on'
          ? reorderCommit(rows, graph.status, moved, String(target.key), target.dropPosition)
          : undefined;

      if (action) {
        graph?.offer({
          at: pointOf(rowElement(list.current, target.key)),
          title: `Move ${shortOf(rows, moved)}`,
          action,
        });
      }
    },
    onItemDrop: ({ target }) => {
      const into = String(target.key);

      if (!graph || !moving || target.dropPosition !== 'on' || moving === into) return;

      const offered = commitDropOffer(rows, graph, moving, into);

      if (offered) graph.offer({ at: pointOf(rowElement(list.current, target.key)), ...offered });
    },
  });
};

const useJump = (
  jump: { id: string; row: number } | undefined,
  loaded: number,
  graph: ReturnType<typeof useGraphPages>['graph'],
  rowHeight: number,
) => {
  const list = useRef<HTMLDivElement>(null);

  const more = useEffectEvent(() => {
    if (graph.hasNextPage && !graph.isFetchingNextPage) void graph.fetchNextPage();
  });

  useEffect(() => {
    if (!jump) return;

    if (jump.row >= loaded) {
      more();

      return;
    }

    const scroller = list.current;
    const content = scroller?.firstElementChild;

    if (!scroller || !content) return;

    const top = Math.max(0, (jump.row + 0.5) * rowHeight - scroller.clientHeight / 2);

    // The virtualizer grows its content after this runs, so the scroll is set again as it grows.
    const place = () => {
      scroller.scrollTop = top;

      if (Math.abs(scroller.scrollTop - top) < 1) grown.disconnect();
    };

    const grown = new ResizeObserver(place);

    grown.observe(content);
    place();

    return () => grown.disconnect();
  }, [jump, loaded, rowHeight]);

  return list;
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
        <AuthorAvatar author={row.author} size={16} />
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
      <AuthorAvatar author={row.author} size={16} />
      <span className="git-graph-name">{row.author.name}</span>
    </span>
    <time dateTime={row.date}>{DAY.format(new Date(row.date))}</time>
    <span className="mono">{row.short}</span>
  </>
);

type GraphRowItemProps = GraphRowProps & {
  current: boolean;
  match: boolean;
  jumped: boolean;
  onOpen: (row: GitGraphRow) => void;
  onAsk: (row: GitGraphRow) => void;
};

const GraphRowItem: FC<GraphRowItemProps> = ({
  current,
  match,
  jumped,
  onOpen,
  onAsk,
  ...shown
}) => {
  const { row, variant } = shown;
  const graph = use(GraphContext);
  const compare = use(CompareWithWorkingTree);
  const openMenu = useContextMenu();
  const Row = variant === 'panel' ? PanelRow : TableRow;

  return (
    <GridListItem
      id={row.id}
      textValue={row.subject}
      className="git-graph-row"
      data-current={current || undefined}
      data-dim={row.dim || undefined}
      data-match={match || undefined}
      data-jump={jumped || undefined}
      data-context-menu
      onContextMenu={(event) => {
        if (graph) {
          openMenu?.(
            event,
            commitMenu(
              row,
              { at: { x: event.clientX, y: event.clientY }, graph },
              () => onOpen(row),
              () => onAsk(row),
              compare && (() => compare(row.id)),
            ),
          );
        }
      }}
    >
      <Button slot="drag" className="git-drag" aria-label={`Move ${row.short}`} isDisabled={!graph}>
        <GripVertical size={12} />
      </Button>
      <Row {...shown} />
    </GridListItem>
  );
};

type GraphRowsProps = {
  target: GitTarget;
  filters: GraphFilters;
  variant: GraphVariant;
  label: string;
  selected?: string;
  onOpen: (row: GitGraphRow) => void;
  status?: GitStatus;
  actions?: GitActions;
  jump?: { id: string; row: number };
  focus?: GraphFocus;
  onAsked?: (key: string) => void;
  paneJump?: Record<string, string>;
};

const useGraphContext = (
  status: GitStatus | undefined,
  actions: GitActions | undefined,
  focus: GraphFocus | undefined,
) => {
  const [dragging, setDragging] = useState<Dragged>();
  const { offer, popover } = useGraphOffers(actions);

  const graph: GraphContextValue | undefined =
    status && actions ? { status, dragging, setDragging, offer, focus } : undefined;

  return { graph, popover };
};

const GraphColumns: FC = () => (
  <div className="git-graph-columns" aria-hidden="true">
    <span>Graph</span>
    <span>Commit</span>
    <span>Author</span>
    <span>Date</span>
    <span>SHA</span>
  </div>
);

type GraphEmptyProps = {
  graph: ReturnType<typeof useGraphPages>['graph'];
  filters: GraphFilters;
  variant: GraphVariant;
};

const GraphEmpty: FC<GraphEmptyProps> = ({ graph, filters, variant }) => {
  if (graph.isPending) return <GraphRowBones variant={variant} />;

  if (graph.error) {
    return <ErrorNotice retry={() => void graph.refetch()}>{errorText(graph.error)}</ErrorNotice>;
  }

  return (
    <p className="git-note">
      {filters.author || filters.focus ? 'No commits match these filters.' : 'No commits yet.'}
    </p>
  );
};

export const GraphRows: FC<GraphRowsProps> = ({
  target,
  variant,
  label,
  selected,
  onOpen,
  status,
  actions,
  jump,
  focus,
  onAsked,
  ...props
}) => {
  const filters = variantFilters(props.filters, variant);
  const { graph, search, rows, lanes, hidden } = useGraphPages(target, filters, status?.head);
  const context = useGraphContext(status, actions, focus);
  const list = useJump(jump, rows.length, graph, ROW_HEIGHT[variant]);
  const { dragAndDropHooks } = useCommitDrags(rows, context.graph, list);
  const matches = new Set(search?.matches.map(({ id }) => id));
  const ask = askVisor(target, onAsked);

  return (
    <GraphContext value={context.graph}>
      <div
        className="git-graph"
        {...{ 'data-variant': variant, [VIM.pane]: true, ...props.paneJump }}
        style={cssVars({ '--git-graph-width': `${lanes * LANE_WIDTH}px` })}
      >
        {variant === 'table' && <GraphColumns />}
        <Virtualizer layout={ListLayout} layoutOptions={{ rowHeight: ROW_HEIGHT[variant] }}>
          <GridList
            ref={list}
            aria-label={label}
            className="git-graph-rows"
            onAction={(key) => {
              const row = rows.find((item) => item.id === key);

              if (row) onOpen(row);
            }}
            dragAndDropHooks={dragAndDropHooks}
            renderEmptyState={() => (
              <GraphEmpty graph={graph} filters={filters} variant={variant} />
            )}
          >
            <Collection
              items={rows}
              dependencies={[jump?.id, selected, search, context.graph?.status]}
            >
              {(row) => (
                <GraphRowItem
                  row={row}
                  lanes={lanes}
                  variant={variant}
                  current={row.id === selected}
                  match={matches.has(row.id)}
                  jumped={row.id === jump?.id}
                  onOpen={onOpen}
                  onAsk={(asked) => void ask({ intent: 'explain', commit: asked.id })}
                />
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
        {hidden > 0 && (
          <p className="git-graph-overflow">
            +{hidden} {hidden === 1 ? 'branch' : 'branches'} folded into the last lane
          </p>
        )}
        <DropPopover state={context.popover} />
      </div>
    </GraphContext>
  );
};
