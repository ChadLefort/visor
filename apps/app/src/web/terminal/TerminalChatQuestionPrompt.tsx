import { useMutation } from '@tanstack/react-query';
import { encodeQuestionAnswers } from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatKeyStep,
  TerminalChatQuestion,
} from '@visor/shared/terminal/terminal-chat';
import { errorText } from '@visor/ui/api';
import type { FC } from 'react';

import { QuestionForm } from '~/web/conversation/QuestionForm';

import { sendTerminalKeySteps } from './api';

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
  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The terminal's chat and harness streams push what typing changes.
  const submit = useMutation({
    retry: false,
    mutationFn: (steps: TerminalChatKeyStep[]) => sendTerminalKeySteps(terminalId, steps),
    onSuccess: onSent,
  });

  return (
    <div className="terminal-chat-composer-wrap">
      <QuestionForm
        id={`${terminalId}:${question.id}`}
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
