import { useParams } from '@tanstack/react-router';
import { Bone, Lines, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import {
  AsideSectionBone,
  ButtonBone,
  ComposerBone,
  DetailHeaderBone,
  FeedCardBone,
  IconButtonBone,
  TextBone,
} from '@/web/panels/PageSkeletons';

import { type AsideSection, pullKey, useRememberedPull } from './pull-shape';

import '@/web/panels/assets/panels.css';
import './assets/github.css';
import './assets/skeletons.css';

/** The state pill's outline, quiet, at the size an open pull request's menu has. */
export const StatusPillBone: FC = () => (
  <span className="pull-state-pill pull-state-button pill-bone" aria-hidden="true">
    <Bone width={16} height={16} className="bone-round" />
    <TextBone text="Open" />
    <ChevronDown size={14} aria-hidden="true" />
  </span>
);

// The header as a pull request draws it: its state with refresh beside it on a phone, who wants to
// merge which branch, the diff's size, the stack and the time, then Ask Visor, GitHub and Review.
const PullHeaderBone: FC = () => (
  <DetailHeaderBone
    meta={
      <>
        <div className="pull-status-row">
          <StatusPillBone />
          <IconButtonBone className="pull-refresh-phone" />
        </div>
        <span className="bone-words">
          <Bone width={260} />
          <Bone width={160} />
        </span>
        <Bone width={96} />
        <Bone width={36} />
        <Bone width={104} />
      </>
    }
    actions={
      <>
        <IconButtonBone className="pull-refresh-wide" />
        <ButtonBone label="Ask Visor" icon />
        <ButtonBone label="GitHub" icon />
        <ButtonBone label="Review" icon className="button button-primary" />
      </>
    }
  />
);

const ReviewerBone: FC<{ width: number }> = ({ width }) => (
  <li>
    <Bone width={24} height={24} className="bone-round" />
    <Bone width={width} />
    <span className="icon-button reviewer-action" />
    <Bone width={8} height={8} className="bone-round" />
  </li>
);

// The column beside the conversation: reviewers, labels, checks, merging and linked work.
const FirstAsideBone: FC = () => (
  <aside className="page-aside">
    <AsideSectionBone title="Reviewers" actions={1} index={0}>
      <ul className="reviewer-list">
        <ReviewerBone width={88} />
        <ReviewerBone width={64} />
        <ReviewerBone width={76} />
      </ul>
    </AsideSectionBone>
    <AsideSectionBone title="Labels" actions={1} index={1}>
      <span className="label-list">
        {[88, 64].map((width) => (
          <span key={width} className="label-pill">
            <Bone width={width} />
          </span>
        ))}
      </span>
    </AsideSectionBone>
    <AsideSectionBone title="Checks" index={2}>
      <span className="aside-link">
        <Bone width={16} height={16} className="bone-round" />
        <Bone width={96} />
      </span>
    </AsideSectionBone>
    <AsideSectionBone title="Merge" index={3}>
      <p className="aside-fact">
        <Bone width={15} height={15} className="bone-round" />
        <Bone width={150} />
      </p>
    </AsideSectionBone>
    <section className="panel-linked">
      <div className="aside-heading">
        <h3>Linked work</h3>
        <span className="icon-button aside-heading-action" />
        <ButtonBone label="Link" icon className="button panel-linked-add" />
      </div>
      <p className="panel-muted">
        <Bone width={180} />
      </p>
    </section>
  </aside>
);

/** Section titles that never change, so a remembered one shows for real; others, like a stack's number, are bones. */
const FIXED_TITLES = new Set(['Reviewers', 'Labels', 'Checks', 'Merge', 'Jira', 'Linked work']);

/** A section's lines, as many as fit under its title. */
const linesIn = (height: number) => Math.min(6, Math.max(1, Math.floor((height - 40) / 36)));

/**
 * The column as this pull request showed it last time on this device, each section as tall as it
 * was; for one never shown here, the usual column.
 */
const PullAsideBone: FC<{ sections?: AsideSection[] }> = ({ sections }) => {
  if (!sections) return <FirstAsideBone />;

  return (
    <aside className="page-aside">
      {sections.map(({ title, height }, index) => (
        <section
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Titles can repeat, and bones have nothing else to tell them apart.
          key={index}
          className={`${title === 'Linked work' ? 'panel-linked' : 'page-aside-section'} aside-bone`}
          style={{ ...wave(index + 1), blockSize: height }}
        >
          <h2>
            {FIXED_TITLES.has(title) ? title : <Bone width={Math.min(160, title.length * 8)} />}
          </h2>
          <Lines count={linesIn(height)} />
        </section>
      ))}
    </aside>
  );
};

// A comment left on a line of the diff: the file and line, then the comment under it.
const ThreadBone: FC = () => (
  <article className="feed-card feed-thread" style={wave(4)}>
    <header className="feed-card-heading">
      <Bone width={16} height={16} className="bone-icon" />
      <span className="mono feed-thread-path">
        <Bone width={140} />
      </span>
    </header>
    <div className="thread-comments">
      <div className="thread-comment">
        <div className="thread-comment-heading">
          <Bone width={24} height={24} className="bone-round" />
          <Bone width={72} />
          <Bone width={56} />
        </div>
        <div className="markdown-body">
          <div className="bone-lines">
            <Bone width="64%" />
          </div>
        </div>
      </div>
    </div>
  </article>
);

/** The lines a feed card `height` pixels tall holds under its heading. */
const feedLines = (height: number) => Math.min(8, Math.max(0, Math.floor((height - 60) / 28)));

// The conversation as this pull request showed it last time on this device, each card as tall as
// it was; for one never shown here, the usual: the description, a comment, a comment on a line and
// a review. Then the reply box, and the column beside.
const ConversationBone: FC = () => {
  const {
    owner = '',
    repo = '',
    number = '',
  }: Partial<Record<string, string>> = useParams({
    strict: false,
  });

  const shape = useRememberedPull(pullKey(owner, repo, number));

  return (
    <div className="page-columns">
      <div className="feed">
        {shape?.feed ? (
          shape.feed.map((height, index) => (
            <FeedCardBone
              // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Bones have nothing else to tell them apart.
              key={index}
              lines={feedLines(height)}
              paragraphs={index === 0}
              height={height}
              index={index}
            />
          ))
        ) : (
          <>
            <FeedCardBone lines={4} paragraphs index={0} />
            <FeedCardBone lines={1} index={1} />
            <ThreadBone />
            <FeedCardBone lines={0} index={3} />
          </>
        )}
        <ComposerBone />
      </div>
      <PullAsideBone sections={shape?.sections} />
    </div>
  );
};

type PullSkeletonProps = {
  /** The page's tabs, which are fixed, so they show for real with bones for their counts. */
  tabs: ReactNode;
  /** The open tab's own shape, for Files and Checks; the conversation otherwise. */
  children?: ReactNode;
};

/** A pull request's page as it opens: its header, the tabs, then the open tab. */
export const PullSkeleton: FC<PullSkeletonProps> = ({ tabs, children }) => (
  <div className="page-skeleton" {...skeleton('Reading the pull request')}>
    <PullHeaderBone />
    {tabs}
    {children ?? <ConversationBone />}
  </div>
);
