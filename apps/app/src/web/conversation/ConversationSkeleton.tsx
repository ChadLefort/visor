import { useParams } from '@tanstack/react-router';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';
import { Bone, Lines, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight, ClipboardList, Cpu, MessageSquare, Plus, SquareKanban } from 'lucide-react';
import type { ReactNode } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { StatuslineSkeleton } from '@/web/runs/statusline/StatuslineSkeleton';
import { useRememberedUsageWarning } from '@/web/runs/statusline/usage-warning';

import './assets/composer.css';
import './assets/messages.css';
import './assets/layout.css';
import './assets/progress.css';
import './assets/skeleton.css';
import '@/web/ci/assets/ci.css';
import '@/web/runs/assets/evidence.css';
import '@/web/runs/assets/header.css';
import '@/web/runs/assets/lifecycle.css';
import '@/web/runs/assets/stage-activity.css';
import '@/web/runs/assets/toolbar.css';
import '@/web/shared/assets/stage.css';

// A short exchange, newest at the bottom like the real timeline: the owner's message in its bubble,
// then Visor's longer reply.
const MESSAGES = [
  { role: 'user', lines: 1 },
  { role: 'assistant', lines: 4 },
  { role: 'user', lines: 2 },
  { role: 'assistant', lines: 3 },
] as const;

/** One message's shape, breathing in its turn of the wave. */
export const MessageSkeleton = ({
  role,
  lines,
  index,
}: {
  role: string;
  lines: number;
  index: number;
}) => (
  <div className={`message message-${role}`} style={wave(index)}>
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
      </div>
    </div>
  </div>
);

/** The exchange, with the owner's messages on their side when Appearance puts them there. */
export const MessagesSkeleton = ({ label }: { label?: string }) => {
  // The owner's messages land where they will once they've loaded.
  const sides = useDashboardPart(({ appearance }) => appearance?.messageSides).data;

  return (
    <div
      className="timeline-content"
      {...(label ? skeleton(label) : {})}
      data-timeline-content
      data-message-sides={sides ? '' : undefined}
    >
      {MESSAGES.map((message, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Static skeleton rows.
        <MessageSkeleton key={index} {...message} index={index} />
      ))}
    </div>
  );
};

/**
 * A phone rests an empty composer as one row, and opens it for a limit warning. The skeleton does
 * the same with the warning the account showed last time, so it's the size the composer lands at.
 */
const ComposerSkeleton = () => {
  const warning = useRememberedUsageWarning();

  return (
    <div
      className="composer-wrap"
      style={wave(MESSAGES.length)}
      data-skeleton-resting={warning ? undefined : ''}
    >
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
};

const ActionBone = ({ className = 'icon-button' }: { className?: string }) => (
  <span className={className}>
    <Bone width={18} height={18} className="bone-icon" />
  </span>
);

/**
 * The run's controls at the heading's end, grouped as `RunToolbar` groups them: the terminal and the
 * device preview, the details and focus, then the menu. Phones keep the details and the menu.
 */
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

/** In focus and on phones, the run's title and, for a ticket, its key and stage under it. */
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

// A ticket's stage banner, with the button that starts it, and its folded checklist and agents.
// Which of them a ticket has depends on where it stands, so these hold the room the usual one takes:
// one waiting on the owner to start its next stage, with a checklist and its agents.
const StageSkeleton = () => (
  <>
    <section className="stage-activity" aria-hidden="true">
      <div className="stage-activity-row">
        <div className="stage-activity-label">
          <Bone width={16} height={16} className="bone-round" />
          <Bone width={180} />
        </div>
        <Bone className="bone-box stage-skeleton-button" />
      </div>
    </section>
    <div className="conversation-progress" aria-hidden="true">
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
  </>
);

const DETAILS = [
  { icon: ClipboardList, title: 'Details' },
  { icon: Cpu, title: 'Session' },
];

/** The run's details, folded as they open: their section titles are fixed, so they show for real. */
export const EvidenceSkeleton = ({ label, chat }: { label?: string; chat?: boolean }) => (
  <aside className="evidence-panel" {...(label ? skeleton(label) : {})}>
    {DETAILS.map(({ icon: Icon, title }) => (
      // Folded sections, as the real ones open, that stay shut until their content arrives.
      <details key={title} className="context-section context-disclosure">
        <summary
          className="section-title"
          tabIndex={-1}
          onClick={(event) => event.preventDefault()}
        >
          <Icon size={15} />
          <h2>{title === 'Details' ? `${chat ? 'Chat' : 'Ticket'} details` : title}</h2>
          <ChevronRight size={14} />
        </summary>
      </details>
    ))}
  </aside>
);

type ConversationSkeletonProps = {
  label: string;
  chat?: boolean;
  /** In focus, the run's title takes the heading's place, as it does in `Conversation`. */
  title?: ReactNode;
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

export const ConversationSkeleton = ({ label, chat, title }: ConversationSkeletonProps) => (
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
        {!chat && <StageSkeleton />}
        <ComposerSkeleton />
      </div>
    </section>
    <div className="desktop-run-details">
      <EvidenceSkeleton chat={chat} />
    </div>
  </>
);

/**
 * The links at the header's end: a chat's "Link", and a Jira ticket's chip with its key and a bone
 * for where it stands. Anything else has none to hold room for until it loads.
 */
const LinksSkeleton = ({ chat }: { chat?: boolean }) => {
  const { key }: { key?: string } = useParams({ strict: false });

  if (chat)
    return (
      <nav className="ticket-links" aria-hidden="true">
        <span className="button header-link link-picker-trigger">
          <Plus size={14} />
          <span>Link</span>
        </span>
      </nav>
    );

  if (!key || !isTicketKey(key)) return null;

  return (
    <nav className="ticket-links" aria-hidden="true">
      <span className="button header-link">
        <SquareKanban size={15} />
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

/**
 * A run that isn't listed yet, as `ActiveRun` lays it out: its header over the conversation, or in
 * focus, its title in the conversation's heading.
 */
export const RunSkeleton = ({ label, chat, zen }: RunSkeletonProps) => (
  <section className="active-run">
    {!zen && (
      <header className="run-header run-header-skeleton">
        <div className="run-heading-row">
          <h1>
            <Bone width="48%" />
          </h1>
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
