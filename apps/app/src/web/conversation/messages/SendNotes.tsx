import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import type { SendOutcome } from '@visor/shared/chats/transcript';
import type { ModelChoice } from '@visor/shared/models/model-options';
import { call } from '@visor/ui/api';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { AlertCircle } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

import { useConversationMentions } from '../mentions/conversation-mentions';
import { InlineMention } from '../mentions/InlineMention';
import { useMentionSources } from '../mentions/useMentionSources';
import { StartedChatCard } from './StartedChatCard';
import '../assets/send-notes.css';

type SwitchNoteProps = { model: ModelChoice };

export const SwitchNote: FC<SwitchNoteProps> = ({
  model: { provider, modelId, thinkingLevel },
}) => {
  const known = useMentionSources().models.find(
    (item) => item.provider === provider && item.id === modelId,
  );

  // One signed out since keeps its id, so the note still says what it was.
  const model = known ?? {
    provider,
    id: modelId,
    name: modelId,
    contextWindow: null,
    thinkingLevels: [],
  };

  return (
    <p className="switch-note">
      Switched to{' '}
      <InlineMention
        mention={thinkingLevel ? { kind: 'model', model, thinkingLevel } : { kind: 'model', model }}
      />
    </p>
  );
};

type WorkflowNoteProps = { workflow: NonNullable<SendOutcome['workflow']> };

export const WorkflowNote: FC<WorkflowNoteProps> = ({ workflow: { id, name, outcome } }) => {
  const chip = <InlineMention mention={{ kind: 'workflow', workflow: { id, name } }} />;

  if (outcome === 'kept') return <p className="switch-note">Its workflow can no longer change</p>;

  if (outcome === 'needs-project') {
    return <p className="switch-note">{chip} needs a project here</p>;
  }

  return <p className="switch-note">Now follows {chip}</p>;
};

const useRetryHandOff = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: { id: string; withoutModel?: true }) =>
      call(conversation['hand-offs'].retry.$post({ ...keyed(key), json: input })),
    onSettled: () => void refreshDashboard(client, { conversation: key, streamed: true }),
  });
};

type FailedHandOffProps = { ticketKey: string; handOff: HandOff };

const FailedHandOff: FC<FailedHandOffProps> = ({ ticketKey, handOff }) => {
  const retry = useRetryHandOff(ticketKey);
  const { model, id } = handOff;
  const member = useMentionSources().instances.find((item) => item.url === handOff.instance.url);
  // The link names the instance even when the backend that tried couldn't reach it.
  const instance = { ...handOff.instance, name: member?.name ?? handOff.instance.name };

  return (
    <div className="notice notice-error hand-off-failed" role="alert">
      <AlertCircle size={17} aria-hidden="true" />
      <div>
        <p>
          {handOff.continued
            ? `Couldn't carry on "${handOff.chat?.summary ?? ''}" on`
            : "Couldn't start on"}{' '}
          <InstanceBadge name={instance.name} color={member?.color} icon={member?.icon} />{' '}
          {instance.name}: {handOff.error}
        </p>
        <div className="hand-off-actions">
          <Button
            className="text-button"
            isDisabled={retry.isPending}
            onPress={() => retry.mutate({ id })}
          >
            Try again
          </Button>
          {model && (
            <Button
              className="text-button"
              isDisabled={retry.isPending}
              onPress={() => retry.mutate({ id, withoutModel: true })}
            >
              Use {instance.name}'s default model
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

type HandOffCardsProps = { ids: string[] };

export const HandOffCards: FC<HandOffCardsProps> = ({ ids }) => {
  const mentions = useConversationMentions();
  const handOffs = ids.flatMap((id) => mentions?.handOffs.find((item) => item.id === id) ?? []);

  if (!mentions || !handOffs.length) return null;

  return (
    <div className="send-notes">
      {handOffs.map((handOff) =>
        handOff.status === 'started' && handOff.chat ? (
          <StartedChatCard
            key={handOff.id}
            chat={{
              ...handOff.chat,
              instance: handOff.instance,
              ...(handOff.continued ? { continued: true } : {}),
            }}
          />
        ) : (
          <FailedHandOff key={handOff.id} ticketKey={mentions.ticketKey} handOff={handOff} />
        ),
      )}
    </div>
  );
};
