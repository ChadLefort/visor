import { Picker } from '@visor/cli-shared/popup/Picker';
import type { WorkflowChoice } from '@visor/shared/workflow/workflow-config';

type Followed = { chat?: true; workflow?: string };

type WorkflowPickerProps = {
  about: string;
  used: Followed;
  auto: { name: string; chat?: true };
  choices: readonly Pick<WorkflowChoice, 'id' | 'name'>[];
  onPick: (followed: Followed) => void;
  onLeave: () => void;
};

export const WorkflowPicker = ({
  about,
  used: { chat, workflow },
  auto,
  choices,
  onPick,
  onLeave,
}: WorkflowPickerProps) => {
  const follow = (followed: Followed) => () =>
    onPick({ chat: undefined, workflow: undefined, ...followed });

  const chats = Boolean(chat && !auto.chat);

  return (
    <Picker
      title="Workflow"
      about={about}
      searchable={false}
      initial={chats ? 'chat' : workflow ? `workflow:${workflow}` : 'auto'}
      empty=""
      onLeave={onLeave}
      items={[
        { id: 'auto', label: auto.name, current: !chats && !workflow, run: follow({}) },
        ...(auto.chat
          ? []
          : [
              {
                id: 'chat',
                label: 'Chat',
                detail: 'No stages',
                current: chats,
                run: follow({ chat: true }),
              },
            ]),
        ...choices.map(({ id, name }) => ({
          id: `workflow:${id}`,
          label: name,
          current: !chats && workflow === id,
          run: follow({ workflow: id }),
        })),
      ]}
    />
  );
};
