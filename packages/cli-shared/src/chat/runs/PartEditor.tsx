import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { canRemoveLine, changeLine, removeLine } from '@visor/shared/workflow/split-lines';
import { useState } from 'react';

import { ModelChoicePicker } from '../palette/ModelChoicePicker';
import { Picker } from '../palette/Picker';
import { useChat } from '../screen/store';
import { partText } from './part-plan';
import { PlacePicker } from './PlacePicker';
import { StopPicker } from './StopPicker';
import type { SplitDraft } from './useSplit';

type Field = 'words' | 'project' | 'workflow' | 'stop' | 'model' | 'thinking' | 'place' | 'remove';

type LineChange = Partial<Omit<SplitLine, 'id'>>;

type PartProps = { split: SplitDraft; line: SplitLine };

const stopWords = (split: SplitDraft, line: SplitLine) => {
  const { stop } = split.plan(line);

  if (stop) return stop.name;

  if (line.chat) return 'Plain chats have no stages';

  return line.instance && `${split.place(line)} decides`;
};

type FieldsProps = PartProps & { last: Field; onField: (field: Field) => void };

const Fields = ({ split, line, last, onField }: FieldsProps) => {
  const edit = useChat((state) => state.edit);
  const open = useChat((state) => state.open);
  const { lines, chat, agent, change } = split;
  const model = split.model(line, agent);
  const stops = chat ? stopWords(split, line) : undefined;

  const field = (id: Field, label: string, detail?: string, run?: () => void) => ({
    id,
    label,
    detail,
    run: run ?? (() => onField(id)),
  });

  return (
    <Picker
      title={`Part ${lines.indexOf(line) + 1} of ${lines.length}`}
      about={line.title}
      note={line.brief}
      wide
      searchable={false}
      initial={last}
      empty=""
      onLeave={() => open()}
      items={[
        {
          ...field('words', 'Title and brief', undefined, () =>
            edit({ what: 'part', id: line.id }, partText(line)),
          ),
          key: 'e',
        },
        field('project', 'Project', split.project(line)),
        field('workflow', 'Workflow', split.plan(line).workflow),
        ...(stops ? [field('stop', 'Stops after', stops)] : []),
        field('model', 'Model', line.model ? model.name : `This chat's, ${model.name}`),
        field('thinking', 'Thinking', model.level),
        ...(split.linked ? [field('place', 'Runs on', split.place(line))] : []),
        ...(canRemoveLine(lines)
          ? [
              {
                ...field('remove', 'Remove this part', undefined, () => {
                  open();
                  change(removeLine(lines, line.id));
                }),
                key: 'x',
              },
            ]
          : []),
      ]}
    />
  );
};

type ChoiceProps = PartProps & { onChange: (change: LineChange) => void; onLeave: () => void };

const ProjectPicker = ({ split, line, onChange, onLeave }: ChoiceProps) => {
  const { projects, home } = split;
  const listed = projects.some(({ path }) => path === home);
  const used = line.project ?? home;

  return (
    <Picker
      title="Project"
      about={line.title}
      initial={used}
      empty="Visor knows no projects yet."
      onLeave={onLeave}
      items={[
        ...(listed
          ? []
          : [
              {
                id: 'here',
                label: 'This directory',
                current: line.project === undefined,
                run: () => onChange({ project: undefined }),
              },
            ]),
        ...projects.map(({ path, name }) => ({
          id: path,
          label: name,
          detail: path,
          current: path === used,
          run: () => onChange({ project: path === home ? undefined : path }),
        })),
      ]}
    />
  );
};

const WorkflowPicker = ({ split, line, onChange, onLeave }: ChoiceProps) => {
  const choices = split.workflows?.choices ?? [];

  const follow = (change: Pick<SplitLine, 'chat' | 'workflow'>) => () =>
    onChange({ chat: undefined, workflow: undefined, ...change });

  return (
    <Picker
      title="Workflow"
      about={line.title}
      searchable={false}
      initial={line.chat ? 'chat' : (line.workflow ?? 'auto')}
      empty=""
      onLeave={onLeave}
      items={[
        {
          id: 'auto',
          label: "Project's workflow",
          current: !line.chat && !line.workflow,
          run: follow({}),
        },
        {
          id: 'chat',
          label: 'Chat',
          detail: 'No stages',
          current: line.chat === true,
          run: follow({ chat: true }),
        },
        ...choices.map(({ id, name }) => ({
          id: `workflow:${id}`,
          label: name,
          current: !line.chat && line.workflow === id,
          run: follow({ workflow: id }),
        })),
      ]}
    />
  );
};

type PartPickerProps = ChoiceProps & { field: Field; catalog: string };

const PartPicker = ({ field, catalog, ...props }: PartPickerProps) => {
  const { split, line, onChange, onLeave } = props;

  const moved = (change: LineChange) =>
    onChange(split.chat ? { ...change, stopsAfter: undefined } : change);

  if (field === 'project') return <ProjectPicker {...props} onChange={moved} />;

  if (field === 'workflow') return <WorkflowPicker {...props} onChange={moved} />;

  if (field === 'stop') {
    return (
      <StopPicker
        about={line.title}
        stops={split.plan(line).stops}
        stop={split.plan(line).stop}
        empty={stopWords(split, line)}
        onPick={(stopsAfter) => onChange({ stopsAfter })}
        onLeave={onLeave}
      />
    );
  }

  if (field === 'place') {
    return (
      <PlacePicker
        title="Runs on"
        about={line.title}
        project={line.project ?? split.home}
        used={line.instance}
        onPick={(instance) => moved({ instance })}
        onLeave={onLeave}
      />
    );
  }

  const { model, thinkingLevel } = split.agent;

  return (
    <ModelChoicePicker
      field={field === 'thinking' ? 'thinking' : 'model'}
      about={line.title}
      catalog={catalog}
      choice={line.model}
      unset="This chat's model"
      fallback={{ provider: model.provider, modelId: model.id, thinkingLevel }}
      onChange={(choice) => onChange({ model: choice })}
      onLeave={onLeave}
    />
  );
};

type PartEditorProps = { split: SplitDraft; catalog: string };

export const PartEditor = ({ split, catalog }: PartEditorProps) => {
  const target = useChat((state) => state.target);
  const [last, setLast] = useState<Field>('words');
  const [field, setField] = useState<Field>();
  const line = split.lines.find(({ id }) => id === target);
  const back = () => setField(undefined);

  if (!line) return null;

  if (!field) {
    return (
      <Fields
        {...{ split, line, last }}
        onField={(next) => {
          setLast(next);
          setField(next);
        }}
      />
    );
  }

  return (
    <PartPicker
      {...{ split, line, field, catalog }}
      onChange={(change) => {
        split.change(changeLine(split.lines, line.id, change));
        back();
      }}
      onLeave={back}
    />
  );
};
