import { Bone, lineWidth, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { type OutlineLine, useOutline } from './todos-outline';
import './assets/todos.css';

// A row this tall or taller has a line of chips under its title.
const WITH_CHIPS = 70;

// Today's heading is always there, so it can say so; the others are bones as wide as their names.
const GROUP_NAMES = { today: 'Today', upcoming: '5.5em', someday: '5em' } as const;

// Each line keeps its place in the outline, which keys its bones and staggers their breathing.
type Line = { line: OutlineLine; at: number };

type Group = { name: keyof typeof GROUP_NAMES | 'completed' | 'empty'; at: number; lines: Line[] };

type Row = { height: number; index: number };

type Block = { kind: 'rows' | 'day' | 'nothing'; at: number; rows: Row[] };

// The outline's lines gathered under the group heading each follows.
const groupsOf = (lines: OutlineLine[]) => {
  const groups: Group[] = [];

  lines.forEach((line, at) => {
    if (typeof line === 'string' && line !== 'day' && line !== 'nothing')
      groups.push({ name: line, at, lines: [] });
    else groups.at(-1)?.lines.push({ line, at });
  });

  return groups;
};

// A group's rows, its days with theirs, and Today's line saying nothing's due.
const blocksOf = (lines: Line[]) => {
  const blocks: Block[] = [];

  for (const { line, at } of lines) {
    const last = blocks.at(-1);
    const row = { height: Number(line), index: at };

    if (typeof line !== 'number')
      blocks.push({ kind: line === 'day' ? 'day' : 'nothing', at, rows: [] });
    else if (last && last.kind !== 'nothing') last.rows.push(row);
    else blocks.push({ kind: 'rows', at, rows: [row] });
  }

  return blocks;
};

const RowBone: FC<Row> = ({ height, index }) => (
  <div className="todo-row" style={{ ...wave(index), ...(height ? { height } : {}) }}>
    <span className="icon-button todo-check">
      <Bone width={22} height={22} className="bone-icon" />
    </span>
    <div className="todo-row-main">
      <div className="todo-row-title">
        <Bone width={lineWidth(index)} />
      </div>
      {(height === 0 || height >= WITH_CHIPS) && (
        <div className="todo-chips">
          <span className="todo-chip">
            <Bone width="9em" />
          </span>
          <span className="todo-chip">
            <Bone width="6em" />
          </span>
        </div>
      )}
    </div>
  </div>
);

const Rows: FC<{ rows: Row[] }> = ({ rows }) =>
  rows.length > 0 && (
    <div className="todo-rows">
      {rows.map((row) => (
        <RowBone key={row.index} {...row} />
      ))}
    </div>
  );

const BlockBone: FC<{ block: Block }> = ({ block }) => {
  if (block.kind === 'rows') return <Rows rows={block.rows} />;

  if (block.kind === 'nothing')
    return (
      <p className="todo-group-empty">
        <Bone width="9em" />
      </p>
    );

  return (
    <div className="todo-day">
      <h3>
        <Bone width="4.5em" />
      </h3>
      <Rows rows={block.rows} />
    </div>
  );
};

const GroupBone: FC<{ group: Group }> = ({ group }) => {
  if (group.name === 'empty')
    return (
      <p className="todos-empty">
        <Bone width="16em" className="todos-empty-bone" />
      </p>
    );

  if (group.name === 'completed')
    return (
      <div className="todo-group todo-completed">
        <span className="nav-heading ticket-heading-toggle">
          <Bone width="7em" />
        </span>
      </div>
    );

  const name = GROUP_NAMES[group.name];

  return (
    <div className="todo-group" data-group={group.name}>
      <h2>{group.name === 'today' ? name : <Bone width={name} />}</h2>
      {blocksOf(group.lines).map((block) => (
        <BlockBone key={block.at} block={block} />
      ))}
    </div>
  );
};

/**
 * The list before the dashboard lands, in the outline it last had on this device: its groups, days
 * and rows at their heights, so the to-dos land where their bones were. It never says there's
 * nothing to do.
 */
export const TodosSkeleton: FC = () => {
  const groups = groupsOf(useOutline());

  return (
    <div className="todos-list" {...skeleton('Loading to-dos')}>
      {groups.map((group) => (
        <GroupBone key={group.at} group={group} />
      ))}
    </div>
  );
};
