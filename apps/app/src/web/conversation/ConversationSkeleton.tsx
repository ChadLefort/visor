import { useParams } from '@tanstack/react-router';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';
import { runsInLabel } from '@visor/shared/vms/runs-in';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import { Bone, Lines, skeleton, TextBone, wave } from '@visor/ui/feedback/Skeleton';
import { JiraIcon } from '@visor/ui/marks/BrandIcons';
import {
  ChevronRight,
  ClipboardList,
  Cpu,
  FileCheck2,
  ListTodo,
  MessageSquare,
  Plus,
  Presentation,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { opensFolded, useRunShape } from '~/web/runs/run-shape';
import type { DetailsSection, DetailsSectionId } from '~/web/runs/run-shape';
import { StatuslineSkeleton } from '~/web/runs/statusline/StatuslineSkeleton';

import './assets/composer.css';
import './assets/messages.css';
import './assets/layout.css';
import './assets/progress.css';
import './assets/skeleton.css';
import '~/web/ci/assets/ci.css';
import '~/web/runs/assets/evidence.css';
import '~/web/runs/assets/header.css';
import '~/web/runs/assets/lifecycle.css';
import '~/web/runs/assets/stage-activity.css';
import '~/web/runs/assets/toolbar.css';
import '~/web/shared/assets/stage.css';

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
  const sides = useDashboardPart(({ appearance }) => appearance?.messageSides).data;

  return (
    <div
      className="timeline-content messages-skeleton"
      {...(label ? skeleton(label) : {})}
      data-timeline-content
      data-messages-skeleton
      data-message-sides={sides ? '' : undefined}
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

const ToolbarSkeleton = () => (
  <div className="run-toolbar conversation-skeleton-toolbar" aria-hidden="true">
    <div className="run-toolbar-tools run-toolbar-group" data-has-actions>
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

const TitleSkeleton = ({ chat }: { chat?: boolean }) => (
  <span className="run-title">
    <span>
      <Bone width={180} />
    </span>
    {!chat && (
      <span className="run-title-meta">
        <Bone width={130} />
      </span>
    )}
  </span>
);

type StageSkeletonProps = {
  stage?: number;
  progress?: number;
};

// Which of these a run has depends on where it stands, so they hold the room it took last time.
const StageSkeleton = ({ stage, progress }: StageSkeletonProps) => (
  <>
    {stage !== 0 && (
      <section
        className="stage-activity"
        aria-hidden="true"
        style={stage ? { blockSize: stage } : undefined}
      >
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

const SECTION_TITLES: Record<DetailsSectionId, { icon: LucideIcon; title: string } | undefined> = {
  details: { icon: ClipboardList, title: 'Details' },
  planning: { icon: ListTodo, title: 'Todos and events' },
  results: { icon: FileCheck2, title: 'Stage results' },
  artifacts: { icon: Presentation, title: 'Artifacts' },
  session: { icon: Cpu, title: 'Session' },
  setup: undefined,
};

const FIRST_SECTIONS: DetailsSection[] = [
  { id: 'details', height: 0 },
  { id: 'session', height: 0 },
];

const SUMMARY_HEIGHT = 44;

const linesFor = (height: number) =>
  Math.min(8, Math.max(1, Math.floor((height - SUMMARY_HEIGHT) / 32)));

const SectionSkeleton = ({ id, height, chat }: DetailsSection & { chat?: boolean }) => {
  const heading = SECTION_TITLES[id];
  const open = height > 0 && !opensFolded(id);
  const style = height ? { blockSize: height } : undefined;

  if (!heading) {
    return (
      <section className="context-section evidence-skeleton-section" style={style}>
        <Lines count={linesFor(height + SUMMARY_HEIGHT)} />
      </section>
    );
  }

  const { icon: Icon, title } = heading;

  return (
    // Folded or open as the real one opens, and shut to the hand until its content arrives.
    <details
      className="context-section context-disclosure evidence-skeleton-section"
      open={open}
      style={style}
    >
      <summary className="section-title" tabIndex={-1} onClick={(event) => event.preventDefault()}>
        <Icon size={15} />
        <h2>{id === 'details' ? `${chat ? 'Chat' : 'Ticket'} details` : title}</h2>
        {(id === 'results' || id === 'artifacts') && (
          <span className="subtle-count">
            <Bone width={12} />
          </span>
        )}
        <ChevronRight size={14} />
      </summary>
      {open && (
        <div className="evidence-skeleton-lines">
          <Lines count={linesFor(height)} />
        </div>
      )}
    </details>
  );
};

export const EvidenceSkeleton = ({ label, chat }: { label?: string; chat?: boolean }) => {
  const sections = useRunShape(chat)?.details ?? FIRST_SECTIONS;

  return (
    <aside className="evidence-panel" {...(label ? skeleton(label) : {})}>
      {sections.map((section) => (
        <SectionSkeleton key={section.id} {...section} chat={chat} />
      ))}
    </aside>
  );
};

type ConversationSkeletonProps = {
  label: string;
  chat?: boolean;
  title?: ReactNode;
  details?: boolean;
};

const HeadingSkeleton = ({ title }: Pick<ConversationSkeletonProps, 'title'>) => (
  <div className="panel-heading" data-panel-heading>
    <div className="conversation-heading-title">
      {title ? <ActionBone className="mobile-sheet-trigger" /> : <MessageSquare size={18} />}
      <h2>{title ?? 'Conversation'}</h2>
      {!title && (
        <span className="subtle-count">
          <Bone width={16} />
        </span>
      )}
    </div>
    <ToolbarSkeleton />
  </div>
);

export const ConversationSkeleton = ({
  label,
  chat,
  title,
  details = true,
}: ConversationSkeletonProps) => (
  <>
    <section
      className="conversation-panel conversation-skeleton"
      {...skeleton(label)}
      data-conversation-panel
      data-conversation-skeleton
    >
      <HeadingSkeleton title={title} />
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

const RunsInSkeleton = ({ chat }: { chat?: boolean }) => (
  <span className="badge runs-in-tag" aria-hidden="true">
    <Bone width={13} height={13} className="bone-icon" />
    <span className="runs-in-tag-label">
      <TextBone text={useRunShape(chat)?.runsIn ?? runsInLabel(null)} />
    </span>
  </span>
);

const LinksSkeleton = ({ chat }: { chat?: boolean }) => {
  const { key }: { key?: string } = useParams({ strict: false });
  const links = useRunShape(chat)?.links;

  if (links) {
    return links.length ? (
      <nav className="ticket-links" aria-hidden="true">
        {links.map((width, index) => (
          <span key={index} className="button header-link" style={{ inlineSize: width }}>
            <Bone width="70%" />
          </span>
        ))}
      </nav>
    ) : null;
  }

  if (chat) {
    return (
      <nav className="ticket-links" aria-hidden="true">
        <span className="button header-link link-picker-trigger">
          <Plus size={14} />
          <span>Link</span>
        </span>
      </nav>
    );
  }

  if (!key || !isTicketKey(key)) return null;

  return (
    <nav className="ticket-links" aria-hidden="true">
      <span className="button header-link">
        <JiraIcon size={15} />
        {key}
        <span className="status-label">
          <Bone width={7} height={7} className="bone-round" />
          <Bone width={62} />
        </span>
      </span>
    </nav>
  );
};

// Most tickets wait on the owner at some stage, which puts a badge under that stage's name, so the
// strip holds the badge's row: an invisible one under the first stage.
const LifecycleSkeleton = () => (
  <section className="lifecycle" aria-hidden="true">
    <div className="lifecycle-desktop">
      <ol className="stages">
        {DEFAULT_WORKFLOW.stages.map((stage, index) => (
          <li key={stage.id} className="stage">
            <Bone width={22} height={22} className="bone-round" />
            <span className="stage-label">{stage.name}</span>
            {index === 0 && (
              <span className="stage-state stage-state-reserved">Needs approval</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  </section>
);

type RunSkeletonProps = { label: string; chat?: boolean; zen?: boolean };

export const RunSkeleton = ({ label, chat, zen }: RunSkeletonProps) => (
  <section className="active-run">
    {!zen && (
      <header className="run-header run-header-skeleton">
        <div className="run-heading-row">
          <h1>
            <Bone width="48%" />
          </h1>
          <RunsInSkeleton chat={chat} />
          <LinksSkeleton chat={chat} />
        </div>
      </header>
    )}
    {/* Most tickets run the default workflow's stages, so their names stand in until the ticket's own arrive. */}
    {!zen && !chat && <LifecycleSkeleton />}
    <div className="run-workspace" data-details={zen ? 'hidden' : undefined}>
      <ConversationSkeleton
        label={label}
        chat={chat}
        title={zen ? <TitleSkeleton chat={chat} /> : undefined}
      />
    </div>
  </section>
);
