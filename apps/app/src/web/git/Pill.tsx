import type { GitPill } from '@visor/shared/git';
import { Cloud, GitBranch, Tag } from 'lucide-react';
import { type DragEvent, type FC, use, useRef } from 'react';
import { type DropItem, isTextDropItem, useDrag, useDrop } from 'react-aria-components';

import { BRANCH_TYPE, COMMIT_TYPE, type Dragged, GraphDropsContext, pillDrop } from './graph-drops';
import { middleOut, rowPills } from './pill-row';

const ICONS = { branch: GitBranch, remote: Cloud, tag: Tag } as const;

const dragged = async (items: DropItem[]): Promise<Dragged | undefined> => {
  const [item] = items.filter(isTextDropItem);

  if (item?.types.has(BRANCH_TYPE))
    return { type: 'branch', name: await item.getText(BRANCH_TYPE) };

  if (item?.types.has(COMMIT_TYPE)) {
    const id = await item.getText(COMMIT_TYPE);

    return { type: 'commit', id, short: id.slice(0, 7) };
  }
};

// Drags are for a mouse or trackpad: the row's menu does the same from the keyboard.
const usePillDrops = (pill: GitPill) => {
  const drops = use(GraphDropsContext);
  const ref = useRef<HTMLSpanElement>(null);
  const takes = drops && (pill.kind === 'branch' || pill.kind === 'remote');

  const { dragProps, isDragging } = useDrag({
    isDisabled: !drops || pill.kind !== 'branch',
    getItems: () => [{ [BRANCH_TYPE]: pill.name, 'text/plain': pill.name }],
  });

  const { dropProps, isDropTarget } = useDrop({
    ref,
    isDisabled: !takes,
    getDropOperation: (types) =>
      types.has(BRANCH_TYPE) || (pill.kind === 'branch' && types.has(COMMIT_TYPE))
        ? 'move'
        : 'cancel',
    onDrop: async ({ items }) => {
      const item = await dragged(items);

      if (item && drops) pillDrop(pill, item, drops.status, drops.actions);
    },
  });

  return {
    ref,
    props: {
      ...dragProps,
      ...dropProps,
      // The row is a drag of its own, its commit; a pill's drag is its branch alone.
      onDragStart: (event: DragEvent<HTMLSpanElement>) => {
        event.stopPropagation();
        dragProps.onDragStart?.(event);
      },
    },
    isDragging,
    isDropTarget,
  };
};

type PillProps = { pill: GitPill };

/** A branch, remote branch, tag or HEAD on a commit. Branches drag onto branches and remotes. */
export const Pill: FC<PillProps> = ({ pill }) => {
  const { ref, props, isDragging, isDropTarget } = usePillDrops(pill);

  if (pill.kind === 'head')
    return (
      <span className="git-pill" data-kind="head">
        HEAD
      </span>
    );

  const Icon = ICONS[pill.kind];

  return (
    <span
      {...props}
      ref={ref}
      className="git-pill mono"
      data-kind={pill.kind}
      data-current={pill.current || undefined}
      data-dragging={isDragging || undefined}
      data-drop-target={isDropTarget || undefined}
      title={pill.name}
    >
      <Icon size={11} aria-hidden="true" />
      <span className="git-pill-name">{middleOut(pill.name)}</span>
    </span>
  );
};

type RowPillsProps = { pills: readonly GitPill[] };

/** A row's first two labels, and how many more it has, named in the tooltip. */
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
