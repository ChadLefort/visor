import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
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

import '@/web/panels/assets/panels.css';
import './assets/github.css';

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
const PullAsideBone: FC = () => (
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

// The conversation: the description, a comment, a comment on a line and a review, then the reply
// box.
const ConversationBone: FC = () => (
  <div className="page-columns">
    <div className="feed">
      <FeedCardBone lines={4} paragraphs index={0} />
      <FeedCardBone lines={1} index={1} />
      <ThreadBone />
      <FeedCardBone lines={0} index={3} />
      <ComposerBone />
    </div>
    <PullAsideBone />
  </div>
);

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
