import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  encodeQuestionAnswers,
  type TerminalChatKeyStep,
  type TerminalChatQuestion,
} from '@visor/shared/terminal-chat';
import { errorText } from '@visor/ui/api';
import type { FC } from 'react';

import { QuestionForm } from '@/web/conversation/QuestionForm';

import { sendTerminalKeySteps } from './api';
import { terminalChatStatusKey } from './useTerminalChat';

type TerminalChatQuestionPromptProps = {
  terminalId: string;
  question: TerminalChatQuestion;
  onSent: () => void;
};

export const TerminalChatQuestionPrompt: FC<TerminalChatQuestionPromptProps> = ({
  terminalId,
  question,
  onSent,
}) => {
  const queryClient = useQueryClient();

  const submit = useMutation({
    retry: false,
    mutationFn: (steps: TerminalChatKeyStep[]) => sendTerminalKeySteps(terminalId, steps),
    onSuccess: onSent,
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: terminalChatStatusKey(terminalId) }),
  });

  return (
    <div className="terminal-chat-composer-wrap">
      <QuestionForm
        className="terminal-chat-question"
        items={question.questions}
        // Held after sending until the next question remounts it, so a second tap can't answer twice.
        disabled={submit.isPending || submit.isSuccess}
        error={submit.error ? errorText(submit.error) : undefined}
        onSubmit={(answers) => {
          const steps = encodeQuestionAnswers(question, answers);

          if (steps.length > 0) submit.mutate(steps);
        }}
      />
    </div>
  );
};
