import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { CSSProperties, FC } from 'react';

import { LANE_WIDTH } from './graph-cell';
import { type GraphVariant, ROW_HEIGHT } from './graph-variant';
import './assets/git.css';

/*
 * Git's skeletons, in the classes of what they stand in for, so each bar, row and footer is the
 * size it will be and nothing moves when Git answers.
 */

/** An icon button's room, with a bone the size of its glyph. */
export const IconSlot: FC = () => (
  <span className="git-icon-bone">
    <Bone width={16} height={16} className="bone-icon" />
  </span>
);

/** The checked-out branch's row under the tabs. */
const BranchBones: FC = () => (
  <div className="git-panel-head">
    <span className="git-branch-row">
      <Bone width={15} height={15} className="bone-icon" />
      <span className="git-branch-name">
        <Bone width="70%" />
      </span>
      <Bone width={36} className="bone-text-sm" />
    </span>
  </div>
);

/** How changes show, after a chat's comparison when it has one. */
const ChangesBarBones: FC<{ comparison: boolean }> = ({ comparison }) => (
  <div className="git-changes-bar">
    {comparison && (
      <span className="git-scope">
        <Bone width={124} height="var(--control-height)" className="bone-field" />
      </span>
    )}
    <span className="git-layout-toggle">
      <IconSlot />
      <IconSlot />
    </span>
  </div>
);

/** A tree of changed files: a side's folder over its files, each a row of the tree's height. */
export const TreeBones: FC<{ rows?: number; label?: string }> = ({
  rows = 4,
  label = 'Reading the changes',
}) => (
  <div className="git-change-tree git-tree-bones" {...skeleton(label)}>
    {range(rows).map((index) => (
      <span key={index} className="git-tree-bone" style={wave(index)}>
        <Bone width={16} height={16} className="bone-icon" />
        <Bone width={index ? lineWidth(index) : '30%'} />
      </span>
    ))}
  </div>
);

/** The footer's Ask Visor to commit and its menu. */
const FooterBones: FC = () => (
  <div className="git-panel-footer">
    <Bone width={168} height="var(--control-height)" className="bone-box" />
    <IconSlot />
  </div>
);

/** History's rows, a commit each beside its node on the graph's first lane, in the graph's grid. */
export const GraphRowBones: FC<{ variant: GraphVariant; rows?: number }> = ({
  variant,
  rows = 8,
}) => (
  <div className="git-graph-bones" {...skeleton('Reading the history')}>
    {range(rows).map((index) => (
      <div
        key={index}
        className="git-graph-row"
        style={{ ...wave(index), height: ROW_HEIGHT[variant] }}
      >
        <span className="git-graph-cell-bone">
          <Bone width={10} height={10} className="bone-round" />
        </span>
        {variant === 'panel' ? (
          <span className="git-graph-text">
            <Bone width={lineWidth(index)} />
            <Bone width="55%" className="bone-text-sm" />
          </span>
        ) : (
          <>
            <Bone width={lineWidth(index)} />
            <Bone width="70%" className="bone-text-sm" />
            <Bone width="80%" className="bone-text-sm" />
            <Bone width="90%" className="bone-text-sm" />
          </>
        )}
      </div>
    ))}
  </div>
);

type GitTabBonesProps = {
  tab: 'changes' | 'history';
  /** A chat's comparison picker, beside how changes show. */
  comparison: boolean;
  /** Code's bar over the history, with its way to the full graph. */
  historyBar: boolean;
};

/** A Git tab before its checkout's status: the branch row, then the tab's own bars and rows. */
export const GitTabBones: FC<GitTabBonesProps> = ({ tab, comparison, historyBar }) => (
  <>
    <BranchBones />
    {tab === 'changes' ? (
      <>
        <ChangesBarBones comparison={comparison} />
        <TreeBones />
        <FooterBones />
      </>
    ) : (
      <>
        {historyBar && (
          <div className="git-history-bar">
            <Bone width={140} className="bone-text-sm" />
            <Bone width={110} height={36} className="bone-icon" />
          </div>
        )}
        <div
          className="git-graph"
          data-variant="panel"
          style={{ '--git-graph-width': `${2 * LANE_WIDTH}px` } as CSSProperties}
        >
          <GraphRowBones variant="panel" />
        </div>
      </>
    )}
  </>
);
