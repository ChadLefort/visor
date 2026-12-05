import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { modelReference, stageNameOf } from '@visor/shared/types';
import type { TicketStage } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { Button, Modal, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { Brain, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC, SyntheticEvent } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { useAuthenticated } from '~/web/auth/queries';
import { ComposerForm } from '~/web/conversation/composer/ComposerForm';
import { MessagesSkeleton } from '~/web/conversation/ConversationSkeleton';
import { MessageItem } from '~/web/conversation/messages/MessageItem';
import { conversationMessages } from '~/web/conversation/presentation';
import { TimelineItems } from '~/web/conversation/TimelineItems';
import { useConversationScroll } from '~/web/conversation/useConversationScroll';
import { useModelCatalog } from '~/web/runs/model/queries';
import { Markdown } from '~/web/shared/markdown/Markdown';

import { thinkingColor } from '../statusline/color';
import { useAgentTranscript, useMessageAgent } from './agent-hooks';
import { AGENT_STATUS_LABELS, AgentGlyph, agentLabel } from './agent-identity';
import '../assets/agent-sheet.css';

export const AgentRuntime: FC<{
  ticketKey: string;
  agent: Pick<StageAgentProgress, 'model' | 'thinking'>;
}> = ({ ticketKey, agent }) => {
  const catalog = useModelCatalog(ticketKey);

  const model = catalog.data?.models.find(
    (model) => modelReference(model.provider, model.id) === agent.model,
  );

  const name = model?.name ?? agent.model?.replace(/^[^/]+\//, '');

  return (
    <>
      {name && (
        <span className="agent-model" title={name}>
          {agent.model && <ProviderIcon provider={agent.model.split('/')[0] ?? ''} size={12} />}
          {name}
        </span>
      )}
      {agent.thinking && (
        <span className="agent-thinking" style={{ color: thinkingColor(agent.thinking) }}>
          <Brain size={12} aria-hidden="true" />
          {agent.thinking}
        </span>
      )}
    </>
  );
};

type AgentSheetProps = {
  ticketKey: string;
  stages: readonly TicketStage[];
  agent: StageAgentProgress;
  onClose: () => void;
};

const useSteerDraft = (ticketKey: string, agentId: string, running: boolean) => {
  const steer = useMessageAgent(ticketKey);
  const [content, setContent] = useState('');
  const requestId = useRef<string | undefined>(undefined);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();

    const text = content.trim();

    if (!text || steer.isPending || !running) return;

    if (!requestId.current) requestId.current = crypto.randomUUID();

    steer.mutate(
      { id: agentId, content: text, requestId: requestId.current },
      {
        onSuccess: () => {
          setContent((current) => (current.trim() === text ? '' : current));
          requestId.current = undefined;
        },
      },
    );
  };

  const change = (value: string) => {
    setContent(value);
    requestId.current = undefined;
  };

  return { steer, content, change, submit };
};

export const AgentSheet: FC<AgentSheetProps> = ({ ticketKey, stages, agent: initial, onClose }) => {
  const transcript = useAgentTranscript(ticketKey, initial.id, initial.status === 'running');
  const agent = transcript.data?.agent ?? initial;
  const running = agent.status === 'running';
  const canMessage = running || !agent.council;
  const authenticated = useAuthenticated();
  const { steer, content, change, submit } = useSteerDraft(ticketKey, initial.id, canMessage);

  return (
    <ModalOverlay
      className="agent-sheet-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="agent-sheet">
        <Dialog className="agent-sheet-dialog" aria-label={agentLabel(agent)}>
          <AgentSheetHeader ticketKey={ticketKey} stages={stages} agent={agent} />
          <details className="agent-sheet-assignment">
            <summary>Assignment</summary>
            <p>{agent.assignment}</p>
          </details>
          <AgentLog transcript={transcript} running={running} />
          <div className="agent-sheet-composer">
            {canMessage ? (
              <ComposerForm
                content={content}
                onChange={change}
                onSubmit={submit}
                authenticated={authenticated}
                pending={steer.isPending}
                sendDisabled={!content.trim() || steer.isPending || !authenticated}
                error={steer.error}
                placeholder={running ? 'Steer this subagent...' : 'Resume this subagent...'}
                label={running ? 'Steer subagent' : 'Resume subagent'}
                onVoice={(voice) =>
                  steer.mutate({ id: initial.id, content: voice, requestId: crypto.randomUUID() })
                }
              />
            ) : (
              <p className="agent-sheet-done">
                This council member has finished. Message the primary agent to follow up.
              </p>
            )}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

type AgentSheetHeaderProps = {
  ticketKey: string;
  stages: readonly TicketStage[];
  agent: StageAgentProgress;
};

const AgentSheetHeader = ({ ticketKey, stages, agent }: AgentSheetHeaderProps) => (
  <header className="agent-sheet-heading">
    <span className="agent-sheet-icon agent-identity" data-color={agent.color}>
      <AgentGlyph agent={agent} />
    </span>
    <div className="agent-sheet-title">
      <Heading slot="title" className="agent-identity" data-color={agent.color}>
        {agentLabel(agent)}
      </Heading>
      <p>
        <span className="agent-sheet-status" data-status={agent.status}>
          {AGENT_STATUS_LABELS[agent.status]}
        </span>
        {agent.stage && <span>{stageNameOf({ stages }, agent.stage)}</span>}
        <AgentRuntime ticketKey={ticketKey} agent={agent} />
      </p>
    </div>
    <TooltipTrigger>
      <Button className="icon-button" slot="close" aria-label="Close subagent">
        <X size={18} />
      </Button>
      <Tooltip>Close subagent</Tooltip>
    </TooltipTrigger>
  </header>
);

type AgentLogProps = { transcript: ReturnType<typeof useAgentTranscript>; running: boolean };

const AgentLog = ({ transcript, running }: AgentLogProps) => {
  // The first message is the primary agent's assignment, shown above the log instead, unless a
  // long conversation's first page starts later.
  const loaded = transcript.data?.messages ?? [];
  const messages = conversationMessages(transcript.data?.earlier ? loaded : loaded.slice(1));
  const tools = transcript.data?.tools ?? [];
  const partial = transcript.data?.partial ?? '';

  const { viewport, onScroll, onWheel, onTouchStart, onTouchMove, onKeyDown } =
    useConversationScroll();

  return (
    <div
      ref={viewport}
      className="agent-sheet-log"
      role="region"
      aria-label="Subagent messages"
      tabIndex={0}
      onScroll={onScroll}
      onWheelCapture={onWheel}
      onTouchStartCapture={onTouchStart}
      onTouchMoveCapture={onTouchMove}
      onKeyDownCapture={onKeyDown}
    >
      {/* One box, which the scroll follows as it grows, whatever's first in it. */}
      <div className="agent-sheet-items">
        {transcript.error && <ErrorNotice>{errorText(transcript.error)}</ErrorNotice>}
        {transcript.isPending && <MessagesSkeleton label="Loading the conversation" />}
        <TimelineItems
          messages={messages}
          tools={tools}
          running={running}
          streaming={Boolean(partial)}
          renderMessage={(item) => <MessageItem message={item.message} liveTool={item.liveTool} />}
        />
        {partial && (
          <div className="message-text agent-sheet-partial">
            <Markdown text={partial} streaming />
          </div>
        )}
      </div>
    </div>
  );
};
