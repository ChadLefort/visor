import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { OpenQuestion } from '@visor/shared/agents/ask-question';
import { call } from '@visor/ui/api';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { useSession } from '~/web/auth/queries';
import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

import { QuestionForm } from './QuestionForm';

const useAnswer = (ticketKey: string, onSent?: () => void) => {
  // One id per question, so a retried answer is delivered once.
  const [requestId] = useState(() => crypto.randomUUID());
  const client = useQueryClient();
  const session = useSession();
  const authenticated = session.data?.authenticated === true;

  const answer = useMutation({
    retry: false,
    mutationFn: (content: string) =>
      call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: { content, requestId, images: [] },
        }),
      ),
    onSuccess: onSent,
    onSettled: () => {
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
  });

  const disabled = answer.isPending || !authenticated;

  const send = (content: string) => {
    if (content && !disabled) answer.mutate(content);
  };

  return { error: answer.error, disabled, send };
};

export const QuestionPrompt = ({
  ticketKey,
  question,
  children,
  onSent,
}: {
  ticketKey: string;
  question: OpenQuestion;
  children?: ReactNode;
  onSent?: () => void;
}) => {
  const { error, disabled, send } = useAnswer(ticketKey, onSent);

  return (
    <QuestionForm
      id={question.id}
      items={[question]}
      disabled={disabled}
      error={error?.message}
      onSubmit={([answer]) =>
        send(answer?.customText ?? question.options[answer?.selectedIndices[0] ?? -1]?.label ?? '')
      }
    >
      {children}
    </QuestionForm>
  );
};
