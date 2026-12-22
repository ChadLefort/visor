import { PERMISSION_DECLINE } from '@visor/shared/agents/agent-access';
import type { PermissionRequest } from '@visor/shared/agents/agent-access';
import type { OpenQuestion } from '@visor/shared/agents/ask-question';
import { useState } from 'react';

import type { ConversationActions } from '../backend/actions';
import { QuestionPicker } from '../composer/QuestionPicker';
import { answerKey } from '../screen/drafts';
import { hasDraft } from '../screen/outgoing';
import { useChat, useChatStore } from '../screen/store';

type AskingProps = {
  chat: string;
  permission?: PermissionRequest;
  question?: OpenQuestion;
  actions: ConversationActions;
  tall: boolean;
  onUp: () => void;
};

type QuestionProps = Omit<AskingProps, 'permission' | 'question'> & {
  question: OpenQuestion;
  drafting: boolean;
};

const Question = ({ chat, question: asked, actions, ...props }: QuestionProps) => {
  const { id, question, command, options } = asked;
  const store = useChatStore();
  const [requestId] = useState(() => crypto.randomUUID());

  const send = (answer: string) => {
    store.getState().toLatest();

    return actions.send({ content: answer, requestId });
  };

  return (
    <QuestionPicker
      {...props}
      question={question}
      command={command}
      choices={options}
      own={{ draftKey: answerKey(chat, id), send }}
      onPick={({ label }) => send(label)}
    />
  );
};

export const Asking = ({ chat, permission, question, ...props }: AskingProps) => {
  const drafting = useChat((state) => hasDraft(state, chat));

  if (question) {
    return <Question key={question.id} {...{ chat, question, drafting }} {...props} />;
  }

  if (!permission) return null;

  const { id, title, options } = permission;
  const { actions, ...rest } = props;

  return (
    <QuestionPicker
      key={id}
      {...rest}
      drafting={drafting}
      question={title}
      choices={[...options, { label: PERMISSION_DECLINE }]}
      onPick={(_choice, index) => actions.permission(id, options[index]?.id)}
    />
  );
};
