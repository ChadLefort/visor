import { cssVars } from '@visor/shared/appearance/css-vars';
import { BarBone, Bone, Lines, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { PageTitle } from '~/web/panels/PageBar';
import { useRunShape } from '~/web/runs/run-shape';
import type { DetailsSection, DetailsSectionId } from '~/web/runs/run-shape';
import { StatuslineSkeleton } from '~/web/runs/statusline/StatuslineSkeleton';

import { useMessageSides } from './message-sides';
import './assets/composer.css';
import './assets/messages.css';
import './assets/layout.css';
import './assets/progress.css';
import './assets/skeleton.css';
import '~/web/runs/assets/evidence.css';
import '~/web/runs/assets/header.css';
import '~/web/runs/assets/stage-activity.css';
import '~/web/runs/assets/toolbar.css';

type MessageRow =
  | { id: string; kind: 'message'; role: 'user'; lines: number; bubbleWidth: number }
  | { id: string; kind: 'message'; role: 'assistant'; lines: number; picture?: boolean }
  | { id: string; kind: 'tool'; width: string };

const MESSAGES: readonly MessageRow[] = [
  { id: 'u1', kind: 'message', role: 'user', lines: 1, bubbleWidth: 260 },
  { id: 't1', kind: 'tool', width: '42%' },
  { id: 'a1', kind: 'message', role: 'assistant', lines: 3 },
  { id: 'u2', kind: 'message', role: 'user', lines: 2, bubbleWidth: 340 },
  { id: 'a2', kind: 'message', role: 'assistant', lines: 2, picture: true },
  { id: 'u3', kind: 'message', role: 'user', lines: 1, bubbleWidth: 220 },
  { id: 'a3', kind: 'message', role: 'assistant', lines: 4 },
  { id: 't2', kind: 'tool', width: '34%' },
  { id: 'u4', kind: 'message', role: 'user', lines: 2, bubbleWidth: 310 },
  { id: 'a4', kind: 'message', role: 'assistant', lines: 3 },
  { id: 'u5', kind: 'message', role: 'user', lines: 1, bubbleWidth: 240 },
  { id: 'a5', kind: 'message', role: 'assistant', lines: 3, picture: true },
];

type MessageSkeletonProps = {
  role: 'user' | 'assistant';
  lines: number;
  index: number;
  bubbleWidth?: number;
  picture?: boolean;
};

export const MessageSkeleton = ({
  role,
  lines,
  index,
  bubbleWidth,
  picture,
}: MessageSkeletonProps) => (
  <div
    className={`message message-${role}`}
    data-skeleton-role={role}
    style={
      bubbleWidth ? cssVars({ '--i': index, '--skeleton-bubble': `${bubbleWidth}px` }) : wave(index)
    }
  >
    <span className="message-avatar">
      <Bone width="100%" height="100%" className="bone-icon" />
    </span>
    <div className="message-body">
      <div className="message-heading">
        <strong>
          <Bone width={role === 'user' ? 40 : 18} />
        </strong>
      </div>
      <div className="message-text">
        <Lines count={lines} offset={index * 3} />
        {picture && <Bone className="bone-box message-skeleton-picture" />}
      </div>
    </div>
  </div>
);

const ToolRowSkeleton = ({ width, index }: { width: string; index: number }) => (
  <div className="skeleton-tool-row" data-skeleton-tool style={wave(index)}>
    <Bone width={16} height={16} className="bone-icon" />
    <Bone width={width} />
  </div>
);

export const MessagesSkeleton = ({ label }: { label?: string }) => {
  const sides = useMessageSides();

  return (
    <div
      className="timeline-content messages-skeleton"
      {...(label ? skeleton(label) : {})}
      data-timeline-content
      data-messages-skeleton
      {...sides}
    >
      {MESSAGES.map((row, index) =>
        row.kind === 'tool' ? (
          <ToolRowSkeleton key={row.id} width={row.width} index={index} />
        ) : (
          <MessageSkeleton
            key={row.id}
            role={row.role}
            lines={row.lines}
            bubbleWidth={row.role === 'user' ? row.bubbleWidth : undefined}
            picture={row.role === 'assistant' ? row.picture : undefined}
            index={index}
          />
        ),
      )}
    </div>
  );
};

const ComposerSkeleton = () => (
  <div className="composer-wrap" style={wave(6)} data-skeleton-compact="" data-slim="">
    <div className="composer" data-composer>
      <div className="composer-skeleton-field">
        <Bone width="34%" />
      </div>
      <div className="composer-toolbar">
        <Bone className="bone-box composer-skeleton-button" />
        <StatuslineSkeleton />
        <Bone className="bone-box composer-skeleton-button" />
      </div>
    </div>
  </div>
);

const ActionBone = ({ className = 'icon-button' }: { className?: string }) => (
  <span className={className}>
    <Bone width={18} height={18} className="bone-icon" />
  </span>
);

export const ToolbarSkeleton = ({ chat }: { chat?: boolean }) => (
  <div className="run-toolbar conversation-skeleton-toolbar" aria-hidden="true">
    {!chat && (
      <div className="run-toolbar-desktop run-toolbar-group">
        <ActionBone />
      </div>
    )}
    <div className="run-toolbar-tools run-toolbar-group" data-has-actions>
      {!chat && (
        <div className="run-toolbar-desktop">
          <ActionBone />
        </div>
      )}
      <ActionBone />
      <span className="run-toolbar-previews">
        <ActionBone />
      </span>
    </div>
    <div className="run-toolbar-layout">
      <ActionBone className="icon-button conversation-skeleton-details" />
      <ActionBone className="icon-button conversation-skeleton-focus" />
    </div>
    <div className="run-toolbar-overflow">
      <ActionBone />
    </div>
  </div>
);

type StageSkeletonProps = {
  stage?: number;
  progress?: number;
};

const StageSkeleton = ({ stage, progress }: StageSkeletonProps) => (
  <>
    {!!stage && (
      <section className="stage-activity" aria-hidden="true" style={{ blockSize: stage }}>
        <div className="stage-activity-row">
          <div className="stage-activity-label">
            <Bone width={16} height={16} className="bone-round" />
            <Bone width={180} />
          </div>
          <Bone className="bone-box stage-skeleton-button" />
        </div>
      </section>
    )}
    {progress !== 0 && (
      <div
        className="conversation-progress"
        aria-hidden="true"
        style={progress ? { blockSize: progress } : undefined}
      >
        {[88, 72].map((width) => (
          <div key={width} className="progress-group">
            <div className="progress-heading">
              <span className="progress-toggle">
                <ChevronRight size={14} />
                <Bone width={width} />
              </span>
            </div>
          </div>
        ))}
      </div>
    )}
  </>
);

const BottomSkeleton = ({ chat }: { chat?: boolean }) => {
  const shape = useRunShape(chat);

  if (shape?.stage === undefined) return chat ? null : <StageSkeleton />;

  return <StageSkeleton stage={shape.stage} progress={shape.progress ?? 0} />;
};

const SECTION_TITLES: Partial<Record<DetailsSectionId, string>> = {
  linked: 'Linked',
  progress: 'Progress',
  artifacts: 'Artifacts',
  where: 'Where',
};

const section = (id: DetailsSectionId): DetailsSection => ({ id, height: 0 });

const FIRST_SECTIONS = {
  chat: [section('linked'), section('where')],
  ticket: [section('about'), section('linked'), section('progress'), section('where')],
};

const HEADING_HEIGHT = 52;

const linesFor = (height: number) =>
  Math.min(8, Math.max(1, Math.floor((height - HEADING_HEIGHT) / 32)));

const SectionSkeleton = ({ id, height }: DetailsSection) => {
  const title = SECTION_TITLES[id];

  return (
    <section
      className="details-section evidence-skeleton-section"
      style={height ? { blockSize: height } : undefined}
    >
      {title && (
        <header className="details-heading">
          <h2>{title}</h2>
        </header>
      )}
      <Lines count={linesFor(height)} />
    </section>
  );
};

const UsageSkeleton = () => (
  <div className="usage-strip">
    <div className="usage-summary">
      {['Cost', 'Context', 'Cached'].map((label) => (
        <span key={label} className="usage-stat">
          <span>{label}</span>
          <strong>
            <Bone width={36} />
          </strong>
        </span>
      ))}
    </div>
    <BarBone />
  </div>
);

export const EvidenceSkeleton = ({ label, chat }: { label?: string; chat?: boolean }) => {
  const sections = useRunShape(chat)?.details ?? FIRST_SECTIONS[chat ? 'chat' : 'ticket'];

  return (
    <aside className="evidence-panel" {...(label ? skeleton(label) : {})}>
      <div className="details-sections">
        {sections.map((each) => (
          <SectionSkeleton key={each.id} {...each} />
        ))}
      </div>
      <UsageSkeleton />
    </aside>
  );
};

type ConversationSkeletonProps = {
  label: string;
  chat?: boolean;
  heading?: ReactNode;
  details?: boolean;
};

export const ConversationSkeleton = ({
  label,
  chat,
  heading,
  details = true,
}: ConversationSkeletonProps) => (
  <>
    <section
      className="conversation-panel conversation-skeleton"
      {...skeleton(label)}
      data-conversation-panel
      data-conversation-skeleton
    >
      {heading}
      <div className="timeline-region">
        <div className="timeline">
          <MessagesSkeleton />
        </div>
      </div>
      <div className="conversation-bottom">
        <BottomSkeleton chat={chat} />
        <ComposerSkeleton />
      </div>
    </section>
    {details && (
      <div className="desktop-run-details">
        <div className="run-panel">
          <div className="panel-tabs">
            <Bone width={56} />
          </div>
          <div className="run-panel-body">
            <EvidenceSkeleton chat={chat} />
          </div>
        </div>
      </div>
    )}
  </>
);

const FIRST_LINKS = { chat: [70], ticket: [150, 175] };

const LinksSkeleton = ({ chat }: { chat?: boolean }) => {
  const links = useRunShape(chat)?.links ?? FIRST_LINKS[chat ? 'chat' : 'ticket'];

  return (
    <div className="run-links">
      {links.map((width, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Two links can be equally wide, and the remembered order is fixed.
        <span key={index} className="run-link-skeleton" style={{ inlineSize: width }}>
          <Bone width="70%" />
        </span>
      ))}
    </div>
  );
};

type RunSkeletonProps = { label: string; chat?: boolean; zen?: boolean };

export const RunSkeleton = ({ label, chat, zen }: RunSkeletonProps) => (
  <section className="active-run">
    <header className="run-header" aria-hidden="true" data-panel-heading>
      <div className="run-header-main">
        {zen && <ActionBone className="mobile-sheet-trigger" />}
        <PageTitle>
          <h1 aria-hidden="true">
            <Bone width={220} />
          </h1>
        </PageTitle>
        <LinksSkeleton chat={chat} />
      </div>
      <div className="run-header-tools">
        <ToolbarSkeleton chat={chat} />
      </div>
    </header>
    <div className="run-workspace" data-details={zen ? 'hidden' : undefined}>
      <ConversationSkeleton label={label} chat={chat} />
    </div>
  </section>
);
