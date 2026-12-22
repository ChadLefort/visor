import type { ScrollBoxRenderable } from '@opentui/core';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { RefObject } from 'react';

import { useOpenCard } from '../cards/useOpenCard';
import { useOpenAttachment } from '../images/useOpenAttachment';
import type { Move } from '../keys/moves';
import { useOpenRun } from '../runs/useOpenRun';
import { joinDrafts } from '../screen/drafts';
import { useChatStore } from '../screen/store';
import { reportedBy } from './MessageRow';
import { messageOpens } from './transcript-rows';
import type { TranscriptRow, TranscriptSource } from './transcript-rows';

export type RowOpensOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  rows: readonly TranscriptRow[];
  source: TranscriptSource;
  agents: readonly StageAgentProgress[];
};

type Opens = Omit<Move, 'key'> & { withAll?: boolean };

type MessageRow = Extract<TranscriptRow, { type: 'message' }>;

export const useFix = () => {
  const store = useChatStore();

  return (message: string) => {
    const { key = '', drafts, draft, write } = store.getState();

    draft(key, joinDrafts(drafts[key], message));
    write();
  };
};

export const useRowOpens = ({ box, rows, source, agents }: RowOpensOptions) => {
  const store = useChatStore();
  const openRun = useOpenRun();
  const openAttachment = useOpenAttachment();
  const openCard = useOpenCard(rows.some(({ type }) => type === 'card'));
  const fix = useFix();

  const toggle = ({ id, open }: TranscriptRow) => {
    if (!open) box.current?.scrollChildIntoView(id);

    store.getState().fold({ [id]: !open });
  };

  const messageOpen = (row: MessageRow): Opens | undefined => {
    const { message } = row;
    const { run } = message;

    if (run) return { label: 'Open this run', run: () => openRun(run) };

    const agent = reportedBy(message, agents);

    if (agent) {
      return { label: 'Open', run: () => store.getState().openAgent(agent.id), withAll: true };
    }

    return messageOpens(message, source.stages)
      ? { label: 'Open', run: () => toggle(row), withAll: true }
      : undefined;
  };

  return (row: TranscriptRow): Opens | undefined => {
    switch (row.type) {
      case 'message':
        return messageOpen(row);
      case 'carry-on':
        return { label: 'Carry on', run: () => store.getState().open('carry-on', row.run) };
      case 'fix':
        return { label: row.label, run: () => fix(row.fix) };
      case 'attachment':
        return {
          label: `Open ${row.attachment.kind}`,
          run: () => openAttachment(row.attachment),
        };
      case 'card':
        return {
          label: row.card.kind === 'failed' ? 'Try again' : 'Open',
          run: () => openCard(row.card),
        };
      case 'finding':
        return { label: 'Tick', run: () => toggle(row) };
      default:
        return { label: 'Open', run: () => toggle(row), withAll: true };
    }
  };
};
