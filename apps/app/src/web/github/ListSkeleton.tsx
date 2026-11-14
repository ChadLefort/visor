import { Bone, lineWidth, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import { CountBone, MenuTriggerBone, TextBone } from '@/web/panels/PageSkeletons';

import type { EntryShape, FilterSlot, ListShape, RowShape, StackShape } from './list-shapes';
import '@/web/panels/assets/panels.css';
import './assets/github.css';

type RowBoneProps = {
  shape: RowShape;
  index: number;
  /** A pull request's row: its stack place in the meta line, and its badge and checks aside. */
  pull: boolean;
};

// The meta line: its words as they last read, so it wraps where they will, or the usual widths.
const MetaBones: FC<{ meta?: string[]; pull: boolean }> = ({ meta, pull }) =>
  meta ? (
    meta.map((text, position) => (
      <span key={position} className={position === (pull ? 2 : 1) ? 'mono' : undefined}>
        <TextBone text={text} />
      </span>
    ))
  ) : (
    <>
      <Bone width={pull ? 28 : 24} />
      <Bone width={56} />
      <Bone width={pull ? 230 : 160} />
      <Bone width={pull ? 90 : 56} />
    </>
  );

// A pull request's or run's row, line for line: the title, the meta, any labels, then the side.
const RowBone: FC<RowBoneProps> = ({ shape, index, pull }) => (
  <span className="page-row" style={wave(index)}>
    <Bone width={18} height={18} className="bone-round" />
    <span className="page-row-main">
      <span className="page-row-title">
        <Bone width={lineWidth(index + 1)} />
      </span>
      <span className="page-row-meta">
        <MetaBones meta={shape.meta} pull={pull} />
      </span>
      {shape.labels && (
        <span className="label-list">
          {[70, 56].map((width) => (
            <span key={width} className="label-pill">
              <Bone width={width} />
            </span>
          ))}
        </span>
      )}
    </span>
    {pull && (
      <span className="page-row-side">
        {shape.badge && (
          <span className="badge">
            <Bone width={96} />
          </span>
        )}
        <Bone width={16} height={16} className="bone-round" />
      </span>
    )}
  </span>
);

// A stack's heading, and opened, its parts on the timeline down to the base branch.
const StackBone: FC<{ shape: StackShape; index: number }> = ({ shape, index }) => (
  <div className="pull-stack-group" data-expanded={shape.open || undefined}>
    <h3 className="pull-stack-heading">
      <span className="pull-stack-toggle" style={wave(index)}>
        <ChevronRight size={14} aria-hidden="true" className="pull-stack-chevron" />
        <Bone width={15} height={15} className="bone-icon" />
        <Bone width={64} />
        <CountBone count={shape.stack.length} />
        <span className="ci-status">
          <Bone width={14} height={14} className="bone-round" />
        </span>
      </span>
    </h3>
    {shape.open && (
      <ol className="pull-stack-timeline">
        {shape.stack.map((row, part) => (
          <li key={part}>
            <span className="pull-stack-step" />
            <RowBone shape={row} index={index + part + 1} pull />
          </li>
        ))}
        {shape.base && (
          <li className="pull-stack-base">
            <span className="pull-stack-step" />
            <code className="branch-chip">
              <TextBone text="main" />
            </code>
          </li>
        )}
      </ol>
    )}
  </div>
);

const EntryBone: FC<{ entry: EntryShape; index: number; pull: boolean }> = ({
  entry,
  index,
  pull,
}) =>
  'stack' in entry ? (
    <li className="page-stack">
      <StackBone shape={entry} index={index} />
    </li>
  ) : (
    <li>
      <RowBone shape={entry} index={index} pull={pull} />
    </li>
  );

type ListSkeletonProps = {
  label: string;
  shape: ListShape;
  /** Pull requests, or Actions runs. */
  pull: boolean;
};

// What an empty list says, so its box holds the place it will take.
const EMPTY_TEXT = {
  pulls: 'Nothing open here right now.',
  runs: 'No runs you triggered in the repositories of your open pull requests.',
};

/**
 * A GitHub list as it last loaded here: a card per repository with its count, and each card's
 * rows, labels and stacks, so the list lands where its bones were. A list that was empty holds
 * the empty note's box.
 */
export const ListSkeleton: FC<ListSkeletonProps> = ({ label, shape, pull }) => (
  <div className="page-skeleton" {...skeleton(label)}>
    {shape.groups.length === 0 && (
      <p className="page-empty">
        <TextBone text={EMPTY_TEXT[pull ? 'pulls' : 'runs']} />
      </p>
    )}
    {shape.groups.map((entries, group) => (
      <section key={group} className="page-card" style={wave(group * 3)}>
        <header className="page-card-heading">
          <Bone width={16} height={16} className="bone-icon" />
          <span className="mono">
            <Bone width={group ? 130 : 170} />
          </span>
          <CountBone count={entries.length} />
        </header>
        <ul className="page-rows">
          {entries.map((entry, index) => (
            // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Bones have nothing else to tell them apart.
            <EntryBone key={index} entry={entry} index={group * 3 + index} pull={pull} />
          ))}
        </ul>
      </section>
    ))}
  </div>
);

const FILTER_TEXT: Record<FilterSlot, (pull: boolean) => string> = {
  state: (pull) => (pull ? 'Pull request state' : 'Run state'),
  repo: () => 'All repositories',
  label: () => 'All labels',
  workflow: () => 'All workflows',
};

/** A filter menu that shows once its list loads, at the size its trigger will have. */
export const FilterBone: FC<{ slot: FilterSlot; pull: boolean }> = ({ slot, pull }) => (
  <MenuTriggerBone text={FILTER_TEXT[slot](pull)} />
);
