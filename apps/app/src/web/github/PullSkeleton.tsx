import { useParams } from '@tanstack/react-router';
import { Bone, ButtonBone, Lines, skeleton, TextBone, wave } from '@visor/ui/feedback/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import {
  ComposerBone,
  DetailHeaderBone,
  FeedCardBone,
  IconButtonBone,
} from '~/web/panels/PageSkeletons';

import { pullKey, useRememberedPull } from './pull-shape';
import type { RememberedPull } from './pull-shape';

import '~/web/panels/assets/panels.css';
import './assets/github.css';
import './assets/skeletons.css';

const StatusPillBone: FC = () => (
  <span className="pull-state-pill pull-state-button pill-bone" aria-hidden="true">
    <Bone width={16} height={16} className="bone-round" />
    <TextBone text="Open" />
    <ChevronDown size={14} aria-hidden="true" />
  </span>
);

const PullHeaderBone: FC<{ metaHeight?: number }> = ({ metaHeight }) => (
  <DetailHeaderBone
    metaHeight={metaHeight}
    meta={
      <>
        <div className="pull-status-row">
          <StatusPillBone />
          <span className="issue-key">
            <span className="icon-button copy-button" />
            <span className="icon-button copy-button" />
          </span>
          <IconButtonBone className="pull-refresh-phone" />
        </div>
        <span className="bone-words">
          <Bone width={225} />
          <Bone width={125} />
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

type ConversationShape = Required<Pick<RememberedPull, 'sections' | 'feed'>>;

const FIRST_VISIT: ConversationShape = {
  sections: [
    { title: 'Reviewers', height: 181 },
    { title: 'Labels', height: 88 },
    { title: 'Checks', height: 72 },
    { title: 'Merge', height: 72 },
    { title: 'Linked work', height: 66 },
  ],
  feed: [216, 110, 132, 51],
};

const FIXED_TITLES = new Set(['Reviewers', 'Labels', 'Checks', 'Merge', 'Jira', 'Linked work']);

const linesIn = (height: number) => Math.min(6, Math.max(1, Math.floor((height - 40) / 36)));

const PullAsideBone: FC<Pick<ConversationShape, 'sections'>> = ({ sections }) => (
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

const feedLines = (height: number) => Math.min(8, Math.max(0, Math.floor((height - 60) / 28)));

const ConversationBone: FC<{ shape: ConversationShape }> = ({ shape }) => (
  <div className="page-columns">
    <div className="feed">
      {shape.feed.map((height, index) => (
        <FeedCardBone
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Bones have nothing else to tell them apart.
          key={index}
          lines={feedLines(height)}
          paragraphs={index === 0}
          height={height}
          index={index}
        />
      ))}
      <ComposerBone />
    </div>
    <PullAsideBone sections={shape.sections} />
  </div>
);

type PullSkeletonProps = {
  tabs: ReactNode;
  children?: ReactNode;
};

export const PullSkeleton: FC<PullSkeletonProps> = ({ tabs, children }) => {
  const {
    owner = '',
    repo = '',
    number = '',
  }: Partial<Record<string, string>> = useParams({
    strict: false,
  });

  const shape = { ...FIRST_VISIT, ...useRememberedPull(pullKey(owner, repo, number)) };

  return (
    <div className="page-skeleton" {...skeleton('Reading the pull request')}>
      <PullHeaderBone metaHeight={shape.meta} />
      {tabs}
      {children ?? <ConversationBone shape={shape} />}
    </div>
  );
};
