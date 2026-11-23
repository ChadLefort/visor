import type { GitGraphRow } from '@visor/shared/git';
import type { FC } from 'react';

import { isHead, LANE_WIDTH, laneX, segmentPath } from './graph-cell';

type GraphCellProps = { row: GitGraphRow; lanes: number; height: number };

/** A row's slice of the graph, drawn just as the server laid it out. */
export const GraphCell: FC<GraphCellProps> = ({ row, lanes, height }) => {
  const x = laneX(row.lane);
  const y = height / 2;
  const merge = row.parents.length > 1;

  return (
    <svg className="git-graph-cell" width={lanes * LANE_WIDTH} height={height} aria-hidden="true">
      {row.segments.map((segment) => (
        <path
          key={`${segment.from}:${segment.to}:${segment.half}`}
          d={segmentPath(segment, height)}
          stroke={`var(--${segment.color})`}
        />
      ))}
      {isHead(row) && (
        <circle className="git-graph-head" cx={x} cy={y} r={7} stroke={`var(--${row.color})`} />
      )}
      <circle
        className="git-graph-node"
        data-merge={merge || undefined}
        cx={x}
        cy={y}
        r={merge ? 4 : 4.5}
        stroke={`var(--${row.color})`}
        fill={merge ? 'var(--panel)' : `var(--${row.color})`}
      />
      {row.hidden > 0 && (
        <text
          className="git-graph-hidden"
          x={lanes * LANE_WIDTH - 1}
          y={height - 3}
          textAnchor="end"
        >
          +{row.hidden}
        </text>
      )}
    </svg>
  );
};
