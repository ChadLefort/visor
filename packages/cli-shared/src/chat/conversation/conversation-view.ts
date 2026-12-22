import { openQuestion } from '@visor/shared/agents/ask-question';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import {
  conversationMessages,
  withEmptyTurnNotice,
  withLiveShells,
} from '@visor/shared/transcript/conversation-messages';

import { agentName } from '../agents/agent-look';
import { memberName } from '../council/seats';
import type { TranscriptSource } from '../transcript/transcript-rows';

export const conversationView = (snapshot: ConversationSnapshot) => {
  const { ticket, partial, partialThinking, responseActivity, tools } = snapshot;
  const running = ticket.status === 'running';
  const settled = !running && !partial && !responseActivity && !ticket.failure;

  const messages = withEmptyTurnNotice(
    conversationMessages(withLiveShells(snapshot.messages, snapshot.shells)),
    settled,
  );

  const source: TranscriptSource = {
    messages,
    tools,
    partial,
    partialThinking,
    running,
    stages: ticket.stages,
    runs: snapshot.split?.runs,
    councils: snapshot.council?.runs,
    branch: ticket.branch,
    handOffs: snapshot.handOffs,
    artifacts: snapshot.artifacts,
    quotes: true,
  };

  const agents = snapshot.agents ?? [];

  return {
    source,
    question: openQuestion(messages),
    shell: Object.values(snapshot.shells ?? {}).findLast(({ status }) => status === 'running'),
    waiting: partial || partialThinking || tools.length ? undefined : responseActivity,
    agents: agents.filter(({ council }) => !council),
    members: agents.filter(({ council }) => council),
  };
};

export type ConversationView = ReturnType<typeof conversationView>;

export const openedAgent = ({ agents, members, source }: ConversationView, id?: string) => {
  const agent = [...agents, ...members].find((each) => each.id === id);

  if (!agent?.council) return { agent, beside: agents };

  const council = source.councils?.find((run) => run.id === agent.council)?.members ?? [];
  const member = council.find((each) => each.agent === id);

  return {
    agent,
    member: agent.id,
    beside: members.filter((each) => each.council === agent.council),
    title: member && `${memberName(member, council)}, ${agentName(agent)}`,
  };
};
