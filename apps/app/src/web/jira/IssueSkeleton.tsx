import { Bone, skeleton } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import {
  AsideSectionBone,
  ButtonBone,
  ComposerBone,
  CountBone,
  DetailHeaderBone,
  FeedCardBone,
  IconButtonBone,
  TextBone,
} from '@/web/panels/PageSkeletons';

import '@/web/panels/assets/panels.css';
import './assets/jira.css';

// A person's photo and name.
const PersonBone: FC<{ name: string }> = ({ name }) => (
  <span className="aside-person">
    <Bone width={24} height={24} className="bone-round" />
    <TextBone text={name} />
  </span>
);

const FactBone: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className="aside-fact-row">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

// The column beside the feed: the issue's details, its pull requests and the work linked to it.
const IssueAsideBone: FC = () => (
  <aside className="page-aside">
    <AsideSectionBone title="Details" index={0}>
      <dl className="aside-facts">
        <FactBone label="Assignee">
          <span className="issue-assignee-button">
            <PersonBone name="Firstname Last" />
            <ChevronDown size={14} aria-hidden="true" />
          </span>
        </FactBone>
        <FactBone label="Reporter">
          <PersonBone name="Firstname Lastname" />
        </FactBone>
        <FactBone label="Priority">
          <Bone width={56} />
        </FactBone>
        <FactBone label="Labels">
          <span className="aside-labels">
            <span className="badge">
              <Bone width={28} />
            </span>
          </span>
        </FactBone>
      </dl>
    </AsideSectionBone>
    <AsideSectionBone title="Pull requests" index={1}>
      <p className="panel-muted">
        <Bone width={180} />
      </p>
    </AsideSectionBone>
    <section className="panel-linked">
      <div className="aside-heading">
        <h3>Linked work</h3>
        <span className="icon-button aside-heading-action" />
        <ButtonBone label="Link" icon className="button panel-linked-add" />
      </div>
      <ul className="panel-linked-list">
        <li>
          <span className="button button-quiet panel-linked-item">
            <Bone width={16} height={16} className="bone-round" />
            <span className="panel-linked-summary">
              <Bone width="80%" />
            </span>
            <span className="badge">
              <Bone width={72} />
            </span>
          </span>
        </li>
      </ul>
    </section>
  </aside>
);

// A comment's heading: who, "commented", when, and Reply.
const CommentHeadingBone: FC = () => (
  <>
    <Bone width={24} height={24} className="bone-round" />
    <Bone width={104} />
    <Bone width={72} />
    <time>
      <Bone width={64} />
    </time>
    <ButtonBone label="Reply" icon className="text-button feed-card-action" />
  </>
);

/**
 * A Jira issue as it opens: its key, which the address already gives, in the header beside bones
 * for the rest; then the description, the comments' heading, a comment and the reply box, beside
 * the issue's details, pull requests and linked work.
 */
export const IssueSkeleton: FC<{ issueKey: string }> = ({ issueKey }) => (
  <div className="page-skeleton" {...skeleton('Reading the issue')}>
    <DetailHeaderBone
      meta={
        <>
          <span className="issue-status-pill issue-status-button pill-bone">
            <Bone width={72} />
            <ChevronDown size={14} aria-hidden="true" />
          </span>
          <Bone width={36} />
          <span className="issue-key">
            <span className="mono">{issueKey}</span>
            <span className="icon-button copy-button" />
            <span className="icon-button copy-button" />
          </span>
          <Bone width={112} />
        </>
      }
      actions={
        <>
          <IconButtonBone />
          <ButtonBone label="Jira" icon />
        </>
      }
    />
    <div className="page-columns">
      <div className="feed">
        <FeedCardBone heading={<strong>Description</strong>} lines={1} phoneLines={2} index={0} />
        <h2 className="feed-heading">
          Comments <CountBone count={1} />
        </h2>
        <FeedCardBone heading={<CommentHeadingBone />} lines={1} index={1} />
        <ComposerBone />
      </div>
      <IssueAsideBone />
    </div>
  </div>
);
