import { cssVars } from '@visor/shared/appearance/css-vars';
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { LANE_WIDTH } from './graph-cell';
import { ROW_HEIGHT } from './graph-variant';
import type { GraphVariant } from './graph-variant';
import './assets/git.css';

export const IconSlot: FC = () => (
  <span className="git-icon-bone">
    <Bone width={16} height={16} className="bone-icon" />
  </span>
);

const BranchBones: FC = () => (
  <div className="git-panel-head">
    <span className="git-branch-row">
      <Bone width={15} height={15} className="bone-icon" />
      <span className="git-branch-name">
        <Bone width="70%" />
      </span>
      <Bone width={36} className="bone-text-sm" />
    </span>
    <IconSlot />
  </div>
);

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

const FooterBones: FC = () => (
  <div className="git-panel-footer">
    <div className="git-commit-box">
      <div className="git-commit-skeleton-editor">
        <Bone width="52%" className="bone-text-sm" />
      </div>
      <div className="git-commit-toolbar">
        <div className="git-commit-tools">
          <Bone
            width="var(--control-height)"
            height="var(--control-height)"
            className="bone-icon"
          />
          <Bone width={96} height="var(--control-height)" className="bone-field" />
        </div>
        <div className="git-commit-buttons">
          <Bone width={76} height="var(--control-height)" className="bone-box" />
          <Bone width={68} height="var(--control-height)" className="bone-box" />
        </div>
      </div>
    </div>
  </div>
);

const GRAPH_BONE_ROWS = 8;

export const GraphRowBones: FC<{ variant: GraphVariant }> = ({ variant }) => (
  <div className="git-graph-bones" {...skeleton('Reading the history')}>
    {range(GRAPH_BONE_ROWS).map((index) => (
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
  comparison: boolean;
  historyBar: boolean;
};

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
          style={cssVars({ '--git-graph-width': `${2 * LANE_WIDTH}px` })}
        >
          <GraphRowBones variant="panel" />
        </div>
      </>
    )}
  </>
);
