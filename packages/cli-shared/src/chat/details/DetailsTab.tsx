import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { hasPlanningStep, hasStages, isChat } from '@visor/shared/chats/ticket';

import { doneTodos } from '../dock/todo-marks';
import { fact, sectionRows } from '../facts/fact-rows';
import type { Section } from '../facts/fact-rows';
import { useArtifactRows } from '../facts/useArtifactRows';
import { useLinkRows } from '../facts/useLinkRows';
import { usePlanningRows } from '../facts/usePlanningRows';
import { useSessionRows } from '../facts/useSessionRows';
import {
  chatRows,
  stageRows,
  useChecklistRows,
  useResultRows,
  useTicketRows,
} from '../facts/useTicketRows';
import { useWorkspaceRows } from '../facts/useWorkspaceRows';
import { useChat } from '../screen/store';
import { PanelList } from '../window/PanelList';

export const DetailsTab = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  const folds = useChat((state) => state.folds);
  const fold = useChat((state) => state.fold);
  const { ticket, todos = [] } = snapshot;

  const links = useLinkRows(ticket);
  const checklist = useChecklistRows(todos);
  const described = useTicketRows(ticket);
  const workspace = useWorkspaceRows(ticket);
  const planning = usePlanningRows(ticket.key);
  const results = useResultRows(ticket);
  const artifacts = useArtifactRows(snapshot);
  const session = useSessionRows(snapshot);
  const goesOn = fact('Goes on', ticket.mode === 'auto' ? 'By itself' : 'When you say');

  const chat = isChat(ticket);

  const sections: Section[] = [
    {
      id: 'stages',
      title: 'Stage progress',
      rows: hasStages(ticket) ? [...stageRows(ticket), goesOn] : [],
    },
    {
      id: 'checklist',
      title: 'Checklist',
      count: `${doneTodos(todos)} of ${todos.length} done`,
      rows: checklist,
    },
    {
      id: 'about',
      title: chat ? 'Chat details' : 'Ticket details',
      rows: [...(chat ? chatRows(ticket) : described), ...workspace],
    },
    { id: 'planning', title: 'Todos and events', rows: planning },
    {
      id: 'results',
      title: 'Stage results',
      count: String(ticket.results.length),
      closed: true,
      rows: hasPlanningStep(ticket) ? results : [],
    },
    { id: 'artifacts', title: 'Artifacts', count: String(artifacts.length), rows: artifacts },
    { id: 'session', title: 'Session', rows: session },
  ];

  return (
    <PanelList
      rows={[...links, ...sections.flatMap((section) => sectionRows({ folds, fold }, section))]}
    />
  );
};
