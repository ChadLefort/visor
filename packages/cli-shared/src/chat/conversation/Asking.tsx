import { PERMISSION_DECLINE } from '@visor/shared/agents/agent-access';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import type { ConversationActions } from '../backend/actions';
import { QuestionPicker } from '../composer/QuestionPicker';
import type { ConversationView } from './conversation-view';
import { useRun } from './useRun';

type AskingProps = {
  permission?: ConversationSnapshot['permission'];
  question?: ConversationView['question'];
  actions: ConversationActions;
  tall: boolean;
  onUp: () => void;
};

export const Asking = ({ permission, question, actions, tall, onUp }: AskingProps) => {
  const run = useRun();

  if (permission) {
    const { id, title, options } = permission;

    return (
      <QuestionPicker
        key={id}
        question={title}
        choices={[...options, { label: PERMISSION_DECLINE }]}
        open={false}
        tall={tall}
        onPick={(_choice, index) => run(() => actions.permission(id, options[index]?.id))}
        onWrite={() => {}}
        onUp={onUp}
      />
    );
  }

  return (
    question && (
      <QuestionPicker
        key={question.id}
        question={question.question}
        command={question.command}
        choices={question.options}
        open
        tall={tall}
        onPick={({ label }) => run(() => actions.send(label))}
        onWrite={(answer) => run(() => actions.send(answer))}
        onUp={onUp}
      />
    )
  );
};
