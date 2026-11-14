import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';
import { Bone, Lines, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight, ClipboardList, Cpu, MessageSquare } from 'lucide-react';
import type { ReactNode } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';

import './assets/composer.css';
import './assets/messages.css';
import './assets/layout.css';
import '@/web/runs/assets/evidence.css';
import '@/web/runs/assets/header.css';
import '@/web/runs/assets/lifecycle.css';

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

export const MessagesSkeleton = ({ label }: { label: string }) => {
  // The owner's messages land where they will once they've loaded.
  const sides = useDashboardPart(({ appearance }) => appearance?.messageSides).data;

  return (
    <div
      className="timeline-content"
      {...skeleton(label)}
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

const ComposerSkeleton = () => (
  <div className="composer-wrap" style={wave(MESSAGES.length)}>
    <div className="composer" data-composer>
      <div className="composer-skeleton-field">
        <Bone width="34%" />
      </div>
      <div className="composer-toolbar">
        <Bone width={36} height={36} className="bone-box" />
        <div className="runtime-statusline-container composer-skeleton-status">
          <Bone width={120} />
          <Bone width={56} />
          <Bone width={150} />
        </div>
        <Bone width={36} height={36} className="bone-box" />
      </div>
    </div>
  </div>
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

export const ConversationSkeleton = ({ label, chat, title }: ConversationSkeletonProps) => (
  <>
    <section
      className="conversation-panel conversation-skeleton"
      {...skeleton(label)}
      data-conversation-panel
      data-conversation-skeleton
    >
      <div className="panel-heading" data-panel-heading>
        <div className="conversation-heading-title">
          {title ? (
            <Bone width={22} height={22} className="bone-icon" />
          ) : (
            <MessageSquare size={18} />
          )}
          <h2>{title ?? 'Conversation'}</h2>
        </div>
        {/* In focus, the run's controls sit at the heading's end. */}
        {title && (
          <div className="conversation-skeleton-actions">
            {range(3).map((icon) => (
              <Bone key={icon} width={22} height={22} className="bone-icon" />
            ))}
          </div>
        )}
      </div>
      <div className="timeline-region">
        <div className="timeline">
          <div className="timeline-content" data-timeline-content>
            {MESSAGES.map((message, index) => (
              // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Static skeleton rows.
              <MessageSkeleton key={index} {...message} index={index} />
            ))}
          </div>
        </div>
      </div>
      <div className="conversation-bottom">
        <ComposerSkeleton />
      </div>
    </section>
    <div className="desktop-run-details">
      <EvidenceSkeleton chat={chat} />
    </div>
  </>
);

type RunSkeletonProps = { label: string; chat?: boolean; zen?: boolean };

/**
 * A run that isn't listed yet, as `ActiveRun` lays it out: its header over the conversation, or in
 * focus, its title in the conversation's heading.
 */
export const RunSkeleton = ({ label, chat, zen }: RunSkeletonProps) => (
  <section className="active-run">
    {!zen && (
      <header className="run-header">
        <div className="run-heading-row">
          <h1>
            <Bone width="48%" />
          </h1>
        </div>
      </header>
    )}
    {/* Most tickets run the default workflow's stages, so their names stand in until the ticket's own arrive. */}
    {!zen && !chat && (
      <section className="lifecycle">
        <div className="lifecycle-desktop">
          <ol className="stages">
            {DEFAULT_WORKFLOW.stages.map((stage) => (
              <li key={stage.id} className="stage">
                <Bone width={24} height={24} className="bone-round" />
                <span className="stage-label">{stage.name}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>
    )}
    <div className="run-workspace" data-details={zen ? 'hidden' : undefined}>
      <ConversationSkeleton
        label={label}
        chat={chat}
        title={zen ? <Bone width={180} /> : undefined}
      />
    </div>
  </section>
);
