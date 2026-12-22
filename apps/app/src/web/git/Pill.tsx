import type { GitPill } from '@visor/shared/git/git';
import { pillDrops } from '@visor/shared/git/graph-drops';
import type { Dragged } from '@visor/shared/git/graph-drops';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Cloud, GitBranch, Tag } from 'lucide-react';
import { use, useRef, useState } from 'react';
import type { DragEvent, FC, KeyboardEvent } from 'react';
import { DragPreview, Overlay } from 'react-aria';
import { isTextDropItem, useDrag, useDrop } from 'react-aria-components';
import type { DropItem } from 'react-aria-components';

import { BRANCH_TYPE, COMMIT_TYPE, GraphContext, pointOf } from './graph-context';
import type { Point } from './graph-context';
import { pillMenu } from './graph-menus';
import { middleOut, rowPills } from './pill-row';

const ICONS = { branch: GitBranch, remote: Cloud, tag: Tag } as const;

const KINDS = { branch: 'Branch', remote: 'Remote branch', tag: 'Tag' } as const;

const dragged = async (items: DropItem[]): Promise<Dragged | undefined> => {
  const [item] = items.filter(isTextDropItem);

  if (item?.types.has(BRANCH_TYPE)) {
    return { type: 'branch', name: await item.getText(BRANCH_TYPE) };
  }

  if (item?.types.has(COMMIT_TYPE)) {
    return {
      type: 'commit',
      id: await item.getText(COMMIT_TYPE),
      short: await item.getText('text/plain'),
    };
  }
};

type LabelPill = GitPill & { kind: Exclude<GitPill['kind'], 'head'> };

const draggedName = (item: Dragged) => (item.type === 'branch' ? item.name : item.short);

const usePillDrops = (pill: LabelPill) => {
  const graph = use(GraphContext);
  const ref = useRef<HTMLButtonElement>(null);
  const preview = useRef(null);
  const options = graph?.dragging ? pillDrops(pill, graph.dragging, graph.status) : [];
  // Drawn outside the rows: they clip overflow and contain fixed children.
  const [over, setOver] = useState<Point>();
  const pressed = useRef(false);

  const { dragProps, isDragging } = useDrag({
    isDisabled: !graph || pill.kind !== 'branch',
    preview,
    getItems: () => [{ [BRANCH_TYPE]: pill.name, 'text/plain': pill.name }],
    onDragStart: () => graph?.setDragging({ type: 'branch', name: pill.name }),
    onDragEnd: () => graph?.setDragging(undefined),
  });

  const { dropProps, isDropTarget } = useDrop({
    ref,
    isDisabled: !graph,
    getDropOperation: () => (options.length ? 'move' : 'cancel'),
    onDropEnter: () => {
      const rect = ref.current?.getBoundingClientRect();

      setOver(rect && { x: rect.left, y: rect.top });
    },
    onDropExit: () => setOver(undefined),
    onDrop: ({ items }) => {
      setOver(undefined);

      void dragged(items).then((item) => {
        const offered = item && graph ? pillDrops(pill, item, graph.status) : [];

        if (item && offered.length) {
          graph?.offer({
            at: pointOf(ref.current),
            title: `${draggedName(item)} onto ${pill.name}`,
            options: offered,
          });
        }
      });
    },
  });

  return {
    ref,
    preview,
    graph,
    hint: options[0]?.label,
    over,
    props: {
      ...dragProps,
      ...dropProps,
      onDragStart: (event: DragEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        dragProps.onDragStart?.(event);
      },
      // React Aria starts a keyboard drag on Enter keyup, so only an Enter pressed down here counts.
      onKeyDownCapture: (event: KeyboardEvent<HTMLButtonElement>) => {
        dragProps.onKeyDownCapture?.(event);

        if (event.key === 'Enter' && !graph?.dragging) pressed.current = true;
      },
      onKeyUpCapture: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'Enter' && !pressed.current) return;

        pressed.current = false;
        dragProps.onKeyUpCapture?.(event);
      },
    },
    isDragging,
    isDropTarget,
  };
};

type PillProps = { pill: GitPill };

export const Pill: FC<PillProps> = ({ pill }) =>
  pill.kind === 'head' ? (
    <span className="git-pill" data-kind="head">
      HEAD
    </span>
  ) : (
    <RefPill pill={{ ...pill, kind: pill.kind }} />
  );

type RefPillProps = { pill: LabelPill };

const RefPill: FC<RefPillProps> = ({ pill }) => {
  const { ref, preview, graph, hint, over, props, isDragging, isDropTarget } = usePillDrops(pill);
  const openMenu = useContextMenu();
  const Icon = ICONS[pill.kind];

  return (
    <>
      <button
        {...props}
        ref={ref}
        type="button"
        tabIndex={-1}
        aria-label={`${KINDS[pill.kind]} ${pill.name}`}
        className="git-pill mono"
        data-kind={pill.kind}
        data-current={pill.current || undefined}
        data-dragging={isDragging || undefined}
        data-drop-valid={hint !== undefined || undefined}
        data-drop-target={isDropTarget || undefined}
        data-context-menu
        title={pill.name}
        onContextMenu={(event) => {
          if (graph) {
            openMenu?.(
              event,
              pillMenu(pill, { at: { x: event.clientX, y: event.clientY }, graph }),
            );
          }
        }}
      >
        <Icon size={11} aria-hidden="true" />
        <span className="git-pill-name">{middleOut(pill.name)}</span>
      </button>
      {isDropTarget && hint && over && (
        <Overlay disableFocusManagement>
          <span className="git-drop-hint" style={{ left: over.x, top: over.y }} aria-hidden="true">
            {hint}
          </span>
        </Overlay>
      )}
      <DragPreview ref={preview}>
        {() => (
          <span className="git-pill git-drag-preview mono" data-kind={pill.kind}>
            <Icon size={11} aria-hidden="true" />
            {pill.name}
          </span>
        )}
      </DragPreview>
    </>
  );
};

type RowPillsProps = { pills: readonly GitPill[] };

export const RowPills: FC<RowPillsProps> = ({ pills }) => {
  const { shown, rest } = rowPills(pills);

  return (
    <>
      {shown.map((pill) => (
        <Pill key={`${pill.kind}:${pill.name}`} pill={pill} />
      ))}
      {rest.length > 0 && (
        <span
          className="git-pill"
          data-kind="more"
          title={rest.map(({ name }) => name).join('\n')}
          aria-label={`${rest.length} more: ${rest.map(({ name }) => name).join(', ')}`}
        >
          +{rest.length}
        </span>
      )}
    </>
  );
};
