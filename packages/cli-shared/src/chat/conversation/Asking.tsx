import { PERMISSION_DECLINE } from '@visor/shared/agents/agent-access';
import type { PermissionRequest } from '@visor/shared/agents/agent-access';
import type { OpenQuestion } from '@visor/shared/agents/ask-question';
import { useState } from 'react';

import type { ConversationActions } from '../backend/actions';
import { QuestionPicker } from '../composer/QuestionPicker';

type AskingProps = {
  permission?: PermissionRequest;
  question?: OpenQuestion;
  actions: ConversationActions;
  drafting: boolean;
  tall: boolean;
  onUp: () => void;
};

type QuestionProps = Omit<AskingProps, 'permission' | 'question'> & { question: OpenQuestion };

const Question = ({ question: asked, actions, ...props }: QuestionProps) => {
  const { question, command, options } = asked;
  const [requestId] = useState(() => crypto.randomUUID());
  const send = (answer: string) => actions.send(answer, [], requestId);

  return (
    <QuestionPicker
      {...props}
      question={question}
      command={command}
      choices={options}
      open
      onPick={({ label }) => send(label)}
      onWrite={send}
    />
  );
};

export const Asking = ({ permission, question, ...props }: AskingProps) => {
  if (!permission) return question && <Question key={question.id} question={question} {...props} />;

  const { id, title, options } = permission;
  const { actions, ...rest } = props;

  return (
    <QuestionPicker
      key={id}
      {...rest}
      question={title}
      choices={[...options, { label: PERMISSION_DECLINE }]}
      open={false}
      onPick={(_choice, index) => actions.permission(id, options[index]?.id)}
    />
  );
};
