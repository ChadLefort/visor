import type { OpenQuestion } from '@visor/shared/agents/ask-question';
import type { ReactNode } from 'react';

import { QuestionForm } from './QuestionForm';
import { useAnswer } from './useAnswer';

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
