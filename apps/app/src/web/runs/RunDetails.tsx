import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { chatTickets } from '@visor/shared/chats/chats';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { resourceContainers } from '@visor/shared/chats/resources';
import { conciseResult } from '@visor/shared/chats/result-summary';
import {
  hasPlanningStep,
  hasStages,
  isChat,
  stageNameOf,
  supportsRepository,
} from '@visor/shared/chats/ticket';
import type { PullRequest, Ticket } from '@visor/shared/chats/ticket';
import { parsePullPrefix } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { GENERAL_SCOPE } from '@visor/shared/tasks/scopes';
import { displayTime } from '@visor/shared/time/display-time';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { CopyButton } from '@visor/ui/controls/controls';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import {
  Check,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  FolderGit2,
  Link2,
  Minus,
  PanelRight,
  Presentation,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { Button } from 'react-aria-components';

import { ArtifactCard } from '~/web/artifacts/ArtifactsContext';
import { ClaudeArtifactCard } from '~/web/artifacts/ClaudeArtifactCard';
import { usePhone } from '~/web/ci/phone';
import { ticketLinksOptions } from '~/web/ci/queries';
import { useResourceLinks } from '~/web/ci/resources';
import { TicketLinks } from '~/web/ci/TicketLinks';
import { isGithubUrl } from '~/web/github/links';
import { LinkedPlanning } from '~/web/planning/LinkedPlanning';
import { Markdown, TicketDescription } from '~/web/shared/markdown/Markdown';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { StageList } from './Lifecycle';
import { SessionUsage } from './SessionUsage';
import { TicketRepository } from './TicketRepository';
import { TicketRuntime } from './TicketRuntime';
import './assets/evidence.css';

const RESULT_ICONS = {
  completed: Check,
  skipped: Minus,
  blocked: TriangleAlert,
  returned: Undo2,
} as const;

export const EvidencePanel = ({
  snapshot,
  dashboard,
}: {
  snapshot: ConversationSnapshot;
  dashboard?: Dashboard;
}) => {
  const { ticket } = snapshot;

  const jump = usePaneJump({ leader: 'leader.go-details', icon: PanelRight });

  return (
    <aside
      className="evidence-panel"
      aria-label="Run context and evidence"
      data-run-shape="evidence"
      {...{ [VIM.list]: 'controls' }}
      {...jump}
    >
      <header className="evidence-overview">
        <h2>{ticket.summary}</h2>
        {supportsRepository(ticket) && <TicketLinks ticket={ticket} />}
      </header>
      {hasStages(ticket) && <StageList ticket={ticket} />}
      <TicketDetails ticket={ticket} />
      <LinkedPlanning conversation={ticket.key} />
      {hasPlanningStep(ticket) && <StageResults ticket={ticket} />}
      {(snapshot.artifacts?.length ?? 0) + (snapshot.claudeArtifacts?.length ?? 0) > 0 && (
        <ArtifactsSection
          artifacts={snapshot.artifacts}
          claudeArtifacts={snapshot.claudeArtifacts}
        />
      )}
      <SessionUsage usage={snapshot.usage} ticket={ticket} context={snapshot.agent.context} />
      {supportsRepository(ticket) && <SetupNotices dashboard={dashboard} />}
    </aside>
  );
};

// Settings that apply to every item, so they only speak up when something's missing.
const SetupNotices = ({ dashboard }: { dashboard?: Dashboard }) => {
  if (!dashboard) return null;

  if (dashboard.capabilities.chrome) return null;

  return (
    <section
      className="context-section setup-notices"
      aria-label="Setup"
      data-details-section="setup"
    >
      <p>
        <TriangleAlert size={15} aria-hidden="true" />
        The browser isn&apos;t configured. Open the desktop app, or set a Chrome debugging address
        in Settings, Browser.
      </p>
    </section>
  );
};

const TicketKey = ({ ticket }: { ticket: Ticket }) => {
  const links = useQuery({ ...ticketLinksOptions(ticket), enabled: ticket.source === 'jira' });
  const jira = links.data?.jira;

  return (
    <div className="context-property context-property-copy">
      <span>Ticket</span>
      <span className="mono">{ticket.key}</span>
      {ticket.source === 'jira' && <CopyButton label="Copy ticket key" value={ticket.key} />}
      {jira?.state === 'available' && (
        <CopyButton
          label="Copy ticket link"
          value={jira.url}
          icon={<Link2 size={15} aria-hidden="true" />}
        />
      )}
    </div>
  );
};

type TicketDetailsProps = { ticket: Ticket };

const TicketPhone: React.FC<TicketDetailsProps> = ({ ticket }) => {
  const { clients, change, open } = usePhone(ticket);

  return (
    <>
      {clients.map(({ service }) => (
        <div className="context-property" key={service}>
          <span>{service}</span>
          <Button
            className="button button-small"
            aria-label={`Open on phone: ${service}`}
            isDisabled={change.isPending}
            onPress={() => open(service)}
          >
            Open on phone
          </Button>
        </div>
      ))}
    </>
  );
};

const TicketWorkspace = ({ ticket }: TicketDetailsProps) => {
  const links = useResourceLinks(ticket);

  return (
    <>
      <TicketRepository ticket={ticket} />
      <div className="context-property">
        <span>Started</span>
        <span>{displayTime(ticket.createdAt)}</span>
      </div>
      {ticket.workspace && (
        <div className="workspace-path">
          <FolderGit2 size={14} />
          <code>{pathInVm(ticket.workspace)}</code>
        </div>
      )}
      {ticket.branch && (
        <div className="context-property">
          <span>Branch</span>
          <span className="mono">{ticket.branch}</span>
        </div>
      )}
      {/* A folder that isn't a git repository has no worktree to run anywhere. */}
      {!ticket.plainFolder && <TicketRuntime ticket={ticket} />}
      {resourceContainers(ticket).map((container) => (
        <div className="context-property context-property-copy" key={container.target}>
          <span>{container.title}</span>
          <span className="mono">{container.target}</span>
          <CopyButton label={`Copy ${container.target}`} value={container.target} />
        </div>
      ))}
      {links.map((service) => (
        <div className="context-property" key={service.target}>
          <span>{service.title}</span>
          <a className="mono" href={service.target} target="_blank" rel="noreferrer">
            {isGithubUrl(service.target) && (
              <>
                <GithubIcon size={14} />{' '}
              </>
            )}
            {service.target}
          </a>
        </div>
      ))}
      <TicketPhone ticket={ticket} />
    </>
  );
};

const TicketDetails = ({ ticket }: TicketDetailsProps) => (
  <details className="context-section context-disclosure" open data-details-section="details">
    <summary className="section-title">
      <ClipboardList size={15} />
      <h2>{isChat(ticket) ? 'Chat details' : 'Ticket details'}</h2>
      <ChevronRight size={14} />
    </summary>
    {isChat(ticket) ? (
      <ChatProperties ticket={ticket} />
    ) : (
      <>
        <div className="brief">
          <TicketDescription
            description={ticket.description}
            descriptionDocument={ticket.descriptionDocument}
          />
          {!supportsRepository(ticket) && <p>{GENERAL_SCOPE}</p>}
        </div>
        <TicketKey ticket={ticket} />
      </>
    )}
    <TicketWorkspace ticket={ticket} />
  </details>
);

type StageResultsProps = { ticket: Ticket };

const StageResults = ({ ticket: { results, stages } }: StageResultsProps) => (
  <details
    className="context-section context-disclosure evidence-section"
    data-details-section="results"
  >
    <summary className="section-title">
      <FileCheck2 size={15} />
      <h2>Stage results</h2>
      <span className="subtle-count">{results.length}</span>
      <ChevronRight size={14} />
    </summary>
    {results.length === 0 ? (
      <p className="context-empty">No stage results yet.</p>
    ) : (
      <div className="result-list">
        {results.map((result, index) => (
          <ResultCard
            key={`${result.stage}-${result.recordedAt}`}
            result={result}
            stages={stages}
            open={index === results.length - 1}
          />
        ))}
      </div>
    )}
  </details>
);

type ResultCardProps = {
  result: Ticket['results'][number];
  stages: Ticket['stages'];
  open: boolean;
};

const ResultCard = ({ result, stages, open }: ResultCardProps) => {
  const Icon = RESULT_ICONS[result.outcome];
  const [fullOpen, setFullOpen] = useState(false);

  return (
    <details className="result-card" data-state={result.outcome} open={open}>
      <summary>
        <span className="result-check">
          <Icon size={15} />
        </span>
        <span>
          {stageNameOf({ stages }, result.stage)}
          {result.returnedTo && ` → ${stageNameOf({ stages }, result.returnedTo)}`}
        </span>
        <ChevronRight size={14} />
      </summary>
      <div className="result-content">
        <p>{conciseResult(result.summary)}</p>
        {result.part?.pullRequest && (
          <p>
            Finished part: <PartPull pull={result.part.pullRequest} />
          </p>
        )}
        {result.blockers?.map((blocker) => (
          <p key={blocker}>{blocker}</p>
        ))}
        <details
          className="result-details"
          onToggle={(event) => {
            if (event.currentTarget.open && !fullOpen) setFullOpen(true);
          }}
        >
          <summary>Full result</summary>
          {fullOpen && <Markdown text={result.summary} className="result-markdown" />}
        </details>
        <time dateTime={result.recordedAt}>{displayTime(result.recordedAt)}</time>
      </div>
    </details>
  );
};

type PartPullProps = { pull: PullRequest };

const PartPull = ({ pull }: PartPullProps) => {
  const target = parsePullPrefix(pull.url);

  if (target) {
    return (
      <Link to="/github/$owner/$repo/pull/$number" params={target}>
        pull request #{pull.number}
      </Link>
    );
  }

  return (
    <a href={pull.url} target="_blank" rel="noreferrer">
      {isGithubUrl(pull.url) && <GithubIcon size={14} />} pull request #{pull.number}
    </a>
  );
};

type ArtifactsSectionProps = {
  artifacts: ConversationSnapshot['artifacts'];
  claudeArtifacts: ConversationSnapshot['claudeArtifacts'];
};

const ArtifactsSection = ({ artifacts, claudeArtifacts }: ArtifactsSectionProps) => (
  <details className="context-section context-disclosure" open data-details-section="artifacts">
    <summary className="section-title">
      <Presentation size={15} />
      <h2>Artifacts</h2>
      <span className="subtle-count">
        {(artifacts?.length ?? 0) + (claudeArtifacts?.length ?? 0)}
      </span>
      <ChevronRight size={14} />
    </summary>
    <div className="artifact-cards">
      {artifacts?.map((artifact) => (
        <ArtifactCard
          key={artifact.id}
          id={artifact.id}
          title={artifact.title}
          version={artifact.versions[0]}
        />
      ))}
      {claudeArtifacts?.map((artifact) => (
        <ClaudeArtifactCard key={`claude:${artifact.id}`} artifact={artifact} />
      ))}
    </div>
  </details>
);

const ChatProperties = ({ ticket }: { ticket: Ticket }) => {
  const tickets = chatTickets(ticket);

  return (
    <>
      <div className="context-property">
        <span>Directory</span>
        <span className="mono">
          {ticket.repository ? repositoryName(ticket.repository) : 'No project'}
        </span>
      </div>
      <div className="context-property">
        <span>Edits</span>
        <span>
          {ticket.workspaceMode === 'worktree' ? 'In its own worktree' : 'In the directory'}
        </span>
      </div>
      <div className="context-property">
        <span>{tickets.length > 1 ? 'Linked tickets' : 'Linked ticket'}</span>
        <span className="mono">
          {tickets.length
            ? tickets.map(({ key }, index) => (
                <Fragment key={key}>
                  {index > 0 && ', '}
                  <Link to="/jira/$key" params={{ key }}>
                    {key}
                  </Link>
                </Fragment>
              ))
            : 'None yet'}
        </span>
      </div>
      {tickets.map(
        ({ key, summary }) =>
          summary && (
            <p key={key} className="brief">
              {summary}
            </p>
          ),
      )}
    </>
  );
};
