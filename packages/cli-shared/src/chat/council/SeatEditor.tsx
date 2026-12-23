import { Picker } from '@visor/cli-shared/popup/Picker';
import { copiesLimit } from '@visor/shared/agents/council-lineup';
import type { SlotChange } from '@visor/shared/agents/council-lineup';
import { modelReference } from '@visor/shared/models/model-options';
import { useState } from 'react';

import { useModelNames } from '../agents/useAgentModel';
import { ModelChoicePicker } from '../pickers/ModelChoicePicker';
import { useChat } from '../screen/store';
import { changeSeat } from './seats';
import type { Seat } from './seats';
import type { CouncilDraft } from './useCouncil';

type Field = 'agent' | 'model' | 'thinking' | 'copies' | 'focus';

type SeatProps = { council: CouncilDraft; seat: Seat };

type FieldsProps = SeatProps & { last: Field; copies: number; onField: (field: Field) => void };

const Fields = ({ council, seat, last, copies, onField }: FieldsProps) => {
  const open = useChat((state) => state.open);
  const edit = useChat((state) => state.edit);
  const { agent, model, count, focus = '', id } = seat.slot;
  const modelName = useModelNames(model !== undefined);

  const field = (name: Field, label: string, detail: string, run?: () => void) => ({
    id: name,
    label,
    detail,
    run: run ?? (() => onField(name)),
  });

  return (
    <Picker
      title={seat.title}
      about={`Council: ${council.proposal?.council}`}
      wide
      searchable={false}
      initial={last}
      empty=""
      onLeave={() => open()}
      items={[
        field('agent', 'Agent', agent ?? 'General helper'),
        field(
          'model',
          'Model',
          (model && modelName(modelReference(model.provider, model.modelId))) ?? 'Default model',
        ),
        ...(model ? [field('thinking', 'Thinking', model.thinkingLevel ?? 'Default')] : []),
        ...(copies > 1 ? [field('copies', 'Copies', String(count))] : []),
        ...(seat.part === 'apply'
          ? []
          : [
              field('focus', 'Focus', focus || 'The whole request', () =>
                edit({ what: 'focus', id, back: { pane: 'dock' } }, focus),
              ),
            ]),
      ]}
    />
  );
};

type ChoiceProps = SeatProps & {
  copies: number;
  onChange: (change: SlotChange) => void;
  onLeave: () => void;
};

const AgentPicker = ({ council, seat, onChange, onLeave }: ChoiceProps) => {
  const { agent } = seat.slot;
  const known = council.definitions.map(({ name, description }) => ({ name, description }));
  const missing = agent && !known.some(({ name }) => name === agent) ? [{ name: agent }] : [];

  return (
    <Picker
      title="Agent"
      about={seat.title}
      wide
      initial={agent ?? '/general'}
      empty=""
      onLeave={onLeave}
      items={[
        {
          id: '/general',
          label: 'General helper',
          current: agent === undefined,
          run: () => onChange({ agent: undefined }),
        },
        ...[...missing, ...known].map(({ name }) => ({
          id: name,
          label: name,
          current: name === agent,
          run: () => onChange({ agent: name }),
        })),
      ]}
    />
  );
};

const CopiesPicker = ({ seat, copies, onChange, onLeave }: ChoiceProps) => (
  <Picker
    title="Copies"
    about={seat.title}
    searchable={false}
    initial={String(seat.slot.count)}
    empty=""
    onLeave={onLeave}
    items={Array.from({ length: copies }, (_, at) => ({
      id: String(at + 1),
      label: String(at + 1),
      current: at + 1 === seat.slot.count,
      run: () => onChange({ count: at + 1 }),
    }))}
  />
);

type SeatEditorProps = { council: CouncilDraft; catalog: string };

export const SeatEditor = ({ council, catalog }: SeatEditorProps) => {
  const target = useChat((state) => state.target);
  const [last, setLast] = useState<Field>('agent');
  const [field, setField] = useState<Field>();
  const seat = council.seats.find(({ slot }) => slot.id === target);

  if (!seat) return null;

  const { lineup } = council.edit;
  const copies = seat.part === 'apply' ? 1 : copiesLimit(lineup, seat.part, seat.slot.id);
  const back = () => setField(undefined);

  const change = (next: SlotChange) => {
    council.setLineup(changeSeat(lineup, seat, next));
    back();
  };

  const props = { council, seat, copies, onChange: change, onLeave: back };

  if (field === 'agent') return <AgentPicker {...props} />;

  if (field === 'copies') return <CopiesPicker {...props} />;

  if (field === 'model' || field === 'thinking') {
    return (
      <ModelChoicePicker
        field={field}
        about={seat.title}
        catalog={catalog}
        choice={seat.slot.model}
        unset="Default model"
        onChange={(model) => change({ model })}
        onLeave={back}
      />
    );
  }

  return (
    <Fields
      {...{ council, seat, last, copies }}
      onField={(next) => {
        setLast(next);
        setField(next);
      }}
    />
  );
};
