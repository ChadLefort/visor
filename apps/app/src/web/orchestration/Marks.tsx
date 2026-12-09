import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationPage } from '@visor/shared/navigation/web-shell';
import { CornerUpLeft, GitFork } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';
import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';
import { useSelectedTicket } from '~/web/router/workspace-state';

export const OrchestratorBadge: FC = () => (
  <span className="badge badge-accent orchestrator-badge">
    <GitFork size={13} aria-hidden="true" />
    Orchestrator
  </span>
);

/**
 * Where a run came from; pressing it opens the conversation that started it, on its own instance
 * when that isn't this one.
 */
export const RunOfLink: FC<{ runOf: NonNullable<Ticket['runOf']> }> = ({ runOf }) => {
  const [, select] = useSelectedTicket();
  const elsewhere = useOpenOnInstance();
  const { instance } = runOf;
  const where = instance ? ` on ${instance.name}` : '';

  const open = () => {
    if (!instance) {
      select(runOf.key);

      return;
    }

    // One started before instances named their page falls back to the staged route.
    const path = instance.path ?? conversationPage('conversation', runOf.key);

    void elsewhere.open(instance.name, () => switchInstance(instance.url, path, instance.name));
  };

  return (
    <>
      <Button
        className="ticket-key linked-from"
        aria-label={`Open ${runOf.summary}${where}, which started this run`}
        isDisabled={elsewhere.opening}
        onPress={open}
      >
        <CornerUpLeft size={14} aria-hidden="true" />
        <span className="linked-from-text">Run of {runOf.summary}</span>
        {instance && <LinkedInstanceMark url={instance.url} name={instance.name} />}
      </Button>
      <InstanceUnanswered name={elsewhere.unanswered} />
    </>
  );
};
