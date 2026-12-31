import { useQuery } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { hasStages, isChat, supportsRepository } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { linkTitle } from '@visor/shared/link-picker/offer';
import { GENERAL_SCOPE } from '@visor/shared/tasks/scopes';
import { displayClock, displayTime } from '@visor/shared/time/display-time';
import { IconButton } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { PanelRight, Plus, TriangleAlert } from 'lucide-react';
import type { FC } from 'react';
import { DialogTrigger } from 'react-aria-components';

import { ArtifactCard } from '~/web/artifacts/ArtifactsContext';
import { ClaudeArtifactCard } from '~/web/artifacts/ClaudeArtifactCard';
import { LinkPopover } from '~/web/link-picker/LinkPicker';
import { useLinkedItems } from '~/web/linked/linked-items';
import { LinkedRows } from '~/web/linked/LinkedRows';
import { planningOptions } from '~/web/planning/queries';
import { StageList } from '~/web/runs/stages/StageList';
import { stagesDone } from '~/web/runs/stages/stages-done';
import { TicketDescription } from '~/web/shared/markdown/Markdown';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { DetailsSection } from './DetailsSection';
import { StageResults } from './StageResults';
import { UsageStrip } from './UsageStrip';
import { WhereSection } from './WhereSection';
import '../assets/evidence.css';

type TicketProps = { ticket: Ticket };

const startedLabel = (createdAt: string) =>
  new Date(createdAt).toDateString() === new Date().toDateString()
    ? `Started at ${displayClock(createdAt)}`
    : `Started ${displayTime(createdAt)}`;

const Started: FC<TicketProps> = ({ ticket }) => (
  <p className="details-started">{startedLabel(ticket.createdAt)}</p>
);

const About: FC<TicketProps> = ({ ticket }) => (
  <section className="details-section" aria-label="About" data-details-section="about">
    <div className="brief">
      <TicketDescription
        description={ticket.description}
        descriptionDocument={ticket.descriptionDocument}
      />
      {!supportsRepository(ticket) && <p>{GENERAL_SCOPE}</p>}
    </div>
    <Started ticket={ticket} />
  </section>
);

const Linked: FC<TicketProps> = ({ ticket }) => {
  const { linked, checks, picker } = useLinkedItems(ticket);
  const planning = useQuery(planningOptions(ticket.key));
  const title = picker && linkTitle(picker.offer);

  return (
    <DetailsSection
      id="linked"
      title="Linked"
      accessory={
        picker &&
        title && (
          <DialogTrigger>
            <IconButton label={title}>
              <Plus size={16} aria-hidden="true" />
            </IconButton>
            <LinkPopover title={title} placement="bottom end" search={picker} />
          </DialogTrigger>
        )
      }
    >
      {linked.length > 0 ? (
        <LinkedRows items={linked.flatMap(({ items }) => items)} label="Linked" />
      ) : (
        <p className="details-empty">Nothing linked yet</p>
      )}
      {planning.error && <QueryErrorNotice query={planning} />}
      {checks?.dialog}
    </DetailsSection>
  );
};

const Progress: FC<TicketProps> = ({ ticket }) => {
  const { done, total } = stagesDone(ticket);

  return (
    <DetailsSection id="progress" title="Progress" accessory={`${done} of ${total}`}>
      <StageList ticket={ticket} />
      {ticket.results.length > 0 && <StageResults ticket={ticket} />}
    </DetailsSection>
  );
};

type ArtifactsProps = Pick<ConversationSnapshot, 'artifacts' | 'claudeArtifacts'>;

const Artifacts: FC<ArtifactsProps> = ({ artifacts = [], claudeArtifacts = [] }) => {
  const count = artifacts.length + claudeArtifacts.length;

  if (!count) return null;

  return (
    <DetailsSection id="artifacts" title="Artifacts" accessory={count}>
      <div className="artifact-cards">
        {artifacts.map((artifact) => (
          <ArtifactCard
            key={artifact.id}
            id={artifact.id}
            title={artifact.title}
            version={artifact.versions[0]}
          />
        ))}
        {claudeArtifacts.map((artifact) => (
          <ClaudeArtifactCard key={`claude:${artifact.id}`} artifact={artifact} />
        ))}
      </div>
    </DetailsSection>
  );
};

const BrowserNotice: FC = () => (
  <section
    className="details-section setup-notices"
    aria-label="Setup"
    data-details-section="setup"
  >
    <p>
      <TriangleAlert size={15} aria-hidden="true" />
      The browser isn&apos;t configured. Open the desktop app, or set a Chrome debugging address in
      Settings, Browser.
    </p>
  </section>
);

type EvidencePanelProps = { snapshot: ConversationSnapshot; dashboard?: Dashboard };

export const EvidencePanel: FC<EvidencePanelProps> = ({ snapshot, dashboard }) => {
  const { ticket } = snapshot;
  const chat = isChat(ticket);
  const jump = usePaneJump({ leader: 'leader.go-details', icon: PanelRight });

  return (
    <aside
      className="evidence-panel"
      aria-label="Run context and evidence"
      data-run-shape="evidence"
      {...{ [VIM.list]: 'controls' }}
      {...jump}
    >
      <div className="details-sections">
        {!chat && <About ticket={ticket} />}
        <Linked ticket={ticket} />
        {hasStages(ticket) && <Progress ticket={ticket} />}
        <Artifacts artifacts={snapshot.artifacts} claudeArtifacts={snapshot.claudeArtifacts} />
        <WhereSection ticket={ticket}>{chat && <Started ticket={ticket} />}</WhereSection>
        {supportsRepository(ticket) && dashboard && !dashboard.capabilities.chrome && (
          <BrowserNotice />
        )}
      </div>
      <UsageStrip usage={snapshot.usage} ticket={ticket} context={snapshot.agent.context} />
    </aside>
  );
};
