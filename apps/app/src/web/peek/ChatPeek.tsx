import { useQuery } from '@tanstack/react-query';
import { PERMISSION_DECLINE } from '@visor/shared/agents/agent-access';
import type { PermissionRequest } from '@visor/shared/agents/agent-access';
import { openQuestion } from '@visor/shared/agents/ask-question';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { lifecycleSteps } from '@visor/shared/chats/lifecycle-steps';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { hasStages, isChat, stageNameOf } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { runRowStatus, runStatus, runTitle } from '@visor/shared/workflow/runs';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { ArrowUp, Check } from 'lucide-react';
import { use } from 'react';
import type { FC } from 'react';
import { Button, Form, Input, TextField } from 'react-aria-components';

import { ChatStatus } from '~/web/chats/ChatStatus';
import { useProjectOf } from '~/web/chats/projects/useProjectOf';
import { rowKey } from '~/web/conversation-list/row-key';
import { RowStatus } from '~/web/conversation-list/RowStatus';
import { useAnswer } from '~/web/conversation/useAnswer';
import { useAnswerPermission } from '~/web/conversation/useAnswerPermission';
import { useDashboardPart } from '~/web/data/dashboard';
import { snapshotOptions } from '~/web/data/snapshots';
import { useRunFold } from '~/web/orchestration/useRunFold';
import { useTicketAction } from '~/web/runs/ticket-actions';
import { useUnsentText } from '~/web/shared/unsent-text/unsent-text';

import { PeekContext } from './peek-context';
import { PeekHeading, PeekRead, PeekRows, PeekText } from './PeekParts';

const Stages: FC<{ ticket: Ticket }> = ({ ticket }) => (
  <ol className="peek-stages" aria-label="Stages">
    {lifecycleSteps(ticket).map(({ id, label, state, current }) => (
      <li key={id} data-state={state} aria-current={current ? 'step' : undefined}>
        {state === 'completed' && <Check size={13} aria-hidden="true" />}
        {state === 'running' && <LoadingRing size={12} calm />}
        {label}
      </li>
    ))}
  </ol>
);

type OptionsProps = {
  options: readonly string[];
  disabled: boolean;
  onChoose: (at: number) => void;
};

const Options: FC<OptionsProps> = ({ options, disabled, onChoose }) => (
  <div className="peek-options">
    {options.map((option, at) => (
      <Button key={option} className="button" isDisabled={disabled} onPress={() => onChoose(at)}>
        {option}
      </Button>
    ))}
  </div>
);

const Permission: FC<{ chatKey: string; permission: PermissionRequest }> = ({
  chatKey,
  permission: { id, title, options },
}) => {
  const { close } = use(PeekContext);
  const answer = useAnswerPermission(chatKey, id);

  return (
    <>
      <p className="peek-question">{title}</p>
      <Options
        options={[...options.map(({ label }) => label), PERMISSION_DECLINE]}
        disabled={answer.isPending}
        onChoose={(at) => answer.mutate(options[at]?.id, { onSuccess: close })}
      />
      {answer.error && <ErrorNotice>{answer.error.message}</ErrorNotice>}
    </>
  );
};

const saidLast = ({ partial, messages }: ConversationSnapshot) =>
  partial || messages.findLast(({ role, text }) => role === 'assistant' && text)?.text;

type AskedProps = {
  snapshot: ConversationSnapshot;
  disabled: boolean;
  send: (text: string) => void;
};

const Asked: FC<AskedProps> = ({ snapshot, disabled, send }) => {
  const { ticket, messages } = snapshot;
  const question = openQuestion(messages);

  const suggested =
    question || ticket.status === 'running'
      ? undefined
      : suggestedReplies(messages, ticket.dismissedReplies);

  const options = question?.options.map(({ label }) => label) ?? suggested?.replies ?? [];
  const said = saidLast(snapshot);

  return (
    <>
      {question ? (
        <p className="peek-question">{question.question}</p>
      ) : (
        said && <PeekText text={said} />
      )}
      {question?.command && <pre className="peek-command">{question.command}</pre>}
      {options.length > 0 && (
        <Options options={options} disabled={disabled} onChoose={(at) => send(options[at] ?? '')} />
      )}
    </>
  );
};

type ReplyProps = {
  chatKey: string;
  prompt: string;
  disabled: boolean;
  send: (text: string) => void;
};

const Reply: FC<ReplyProps> = ({ chatKey, prompt, disabled, send }) => {
  const [text, setText] = useUnsentText(`peek:${chatKey}`);

  return (
    <Form
      className="peek-reply"
      onSubmit={(event) => {
        event.preventDefault();
        send(text.trim());
      }}
    >
      <TextField aria-label={prompt} value={text} onChange={setText} maxLength={MAX_MESSAGE_LENGTH}>
        <Input placeholder={prompt} />
      </TextField>
      <Button
        type="submit"
        className="send-button"
        aria-label="Send"
        isDisabled={disabled || !text.trim()}
      >
        <ArrowUp size={14} aria-hidden="true" />
      </Button>
    </Form>
  );
};

const StartStage: FC<{ ticket: Ticket }> = ({ ticket }) => {
  const { close } = use(PeekContext);
  const action = useTicketAction(ticket.key, { toastFailures: true });

  return (
    <div className="peek-options">
      <Button
        className="button button-primary"
        isDisabled={action.isPending}
        onPress={() =>
          action.mutate({ action: 'approve', stage: ticket.stage }, { onSuccess: close })
        }
      >
        Start {stageNameOf(ticket, ticket.stage)}
      </Button>
    </div>
  );
};

const promptFor = (ticket: Ticket, asks: boolean) => {
  if (asks) return 'Or write an answer';

  return ticket.status === 'running' ? 'Add something while it works' : 'Reply';
};

const ChatBody: FC<{ snapshot: ConversationSnapshot }> = ({ snapshot }) => {
  const { ticket, permission, messages } = snapshot;
  const { close } = use(PeekContext);
  const [, setText] = useUnsentText(`peek:${ticket.key}`);

  const { error, disabled, send } = useAnswer(ticket.key, () => {
    setText('');
    close();
  });

  if (permission) return <Permission chatKey={ticket.key} permission={permission} />;

  return (
    <>
      <Asked snapshot={snapshot} disabled={disabled} send={send} />
      <Runs ticket={ticket} />
      {ticket.status === 'approval' && <StartStage ticket={ticket} />}
      <Reply
        chatKey={ticket.key}
        prompt={promptFor(ticket, Boolean(openQuestion(messages)))}
        disabled={disabled}
        send={send}
      />
      {error && <ErrorNotice>{error.message}</ErrorNotice>}
    </>
  );
};

const Runs: FC<{ ticket: Ticket }> = ({ ticket }) => {
  const { rows } = useRunFold(ticket);

  return (
    rows.length > 0 && (
      <PeekRows
        label="Runs"
        rows={rows.map((row) => {
          const { status, label } = 'here' in row ? runRowStatus(row.here) : runStatus(row.remote);
          const mark = <StatusIcon status={status} label={label} />;

          return 'here' in row
            ? {
                key: row.here.key,
                title: row.here.summary,
                provider: row.here.provider,
                mark,
                here: true,
              }
            : {
                key: row.remote.key,
                title: runTitle(row.remote),
                provider: row.remote.provider,
                mark,
                here: false,
              };
        })}
      />
    )
  );
};

const withoutMaker = (model: string) => model.replace(/^Claude /, '');

export const ChatPeek: FC<{ chatKey: string }> = ({ chatKey }) => {
  const listed = useDashboardPart((dashboard) =>
    conversationsOf(dashboard).find(({ key }) => key === chatKey),
  ).data;

  const snapshot = useQuery(snapshotOptions(chatKey));
  const projectOf = useProjectOf();
  const ticket = listed ?? snapshot.data?.ticket;

  if (!ticket) return <PeekRead error={snapshot.error} />;

  const model = snapshot.data?.agent.model;
  const provider = model?.provider ?? ticket.provider;

  return (
    <>
      <PeekHeading
        mark={
          isChat(ticket) ? (
            <ChatStatus chat={ticket} />
          ) : (
            <RowStatus item={ticket} status={ticket.status} />
          )
        }
        title={ticket.summary}
        project={projectOf(ticket.repository)}
        facts={[rowKey(ticket.key), relativeTime(ticket.updatedAt)]}
      >
        {provider && (
          <span className="peek-model">
            <ProviderIcon provider={provider} size={13} />
            {model && withoutMaker(model.name)}
          </span>
        )}
      </PeekHeading>
      {hasStages(ticket) && <Stages ticket={ticket} />}
      {snapshot.data ? <ChatBody snapshot={snapshot.data} /> : <PeekRead error={snapshot.error} />}
    </>
  );
};
