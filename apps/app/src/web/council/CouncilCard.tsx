import { useQuery } from '@tanstack/react-query';
import { memberTitle } from '@visor/shared/agents/council';
import type {
  CouncilLineup,
  CouncilProposal,
  CouncilSlot,
  EditCouncil,
} from '@visor/shared/agents/council';
import {
  addApply,
  addSlot,
  canAddSlot,
  changeApply,
  changeSlot,
  copiesLimit,
  MEMBER_ROLES,
  removeApply,
  removeSlot,
  startLabel,
} from '@visor/shared/agents/council-lineup';
import type { Part, SlotChange } from '@visor/shared/agents/council-lineup';
import { MODE_LABELS, ROLE_HEADINGS } from '@visor/shared/agents/council-progress';
import { IconButton } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Bot, Check, ChevronRight, Plus, Users, X } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  Disclosure,
  DisclosurePanel,
  Heading,
  Label,
  TextArea,
  TextField,
} from 'react-aria-components';

import { agentDefinitionsOptions } from '~/web/conversation/mentions/agent-definitions';
import { ChoiceChip, ModelChoiceChips } from '~/web/orchestration/LineChoices';

import { useDismissCouncil } from './council-api';
import { useCouncilDraft } from './useCouncilDraft';
import '~/web/orchestration/assets/split-card.css';
import '@visor/ui/controls/assets/checkbox.css';
import './assets/council.css';

// A definition's name is its file's, so it can't hold a slash.
const GENERAL = '/general';

const ADD_LABELS: Record<Part, string> = { workers: 'Add a worker', reviewers: 'Add a reviewer' };

type AgentChoiceProps = {
  label: string;
  slot: CouncilSlot;
  onChange: (change: SlotChange) => void;
};

const AgentChoice: FC<AgentChoiceProps & { ticketKey: string }> = ({
  ticketKey,
  label,
  slot,
  onChange,
}) => {
  const definitions = useQuery(agentDefinitionsOptions(ticketKey)).data ?? [];

  const names = new Set([
    ...(slot.agent ? [slot.agent] : []),
    ...definitions.map(({ name }) => name),
  ]);

  const choices = [
    { id: GENERAL, name: 'General helper' },
    ...[...names].map((name) => ({ id: name, name })),
  ];

  return (
    <ChoiceChip
      label={label}
      icon={<Bot size={14} aria-hidden="true" />}
      choices={choices}
      value={slot.agent ?? GENERAL}
      onChange={(id) => onChange({ agent: id === GENERAL ? undefined : id })}
    />
  );
};

type SlotStateProps = { problem?: string | undefined; note?: string | undefined };

const SlotState: FC<SlotStateProps> = ({ problem, note }) =>
  problem || note ? (
    <p className="split-line-readiness" {...(problem ? { 'data-state': 'blocked' } : {})}>
      {problem ?? note}
    </p>
  ) : null;

type SlotRowProps = {
  ticketKey: string;
  part: Part;
  slot: CouncilSlot;
  number: number;
  maxCopies: number;
  removable: boolean;
  problem?: string;
  note?: string;
  onChange: (change: SlotChange) => void;
  onRemove: () => void;
};

const SlotRow: FC<SlotRowProps> = ({
  ticketKey,
  part,
  slot,
  number,
  maxCopies,
  removable,
  problem,
  note,
  onChange,
  onRemove,
}) => {
  const name = memberTitle({ role: MEMBER_ROLES[part], number });

  return (
    <li className="split-line council-slot">
      <div className="split-line-choices" role="group" aria-label={name}>
        <span className="council-slot-name">{name}</span>
        <AgentChoice
          ticketKey={ticketKey}
          label={`Agent for ${name}`}
          slot={slot}
          onChange={onChange}
        />
        <ModelChoiceChips
          ticketKey={ticketKey}
          line={{ title: name, model: slot.model }}
          placeholder="Default model"
          onChange={onChange}
        />
        <UnitNumberField
          label={`Copies of ${name}`}
          labelHidden
          unit={{ one: 'copy', other: 'copies' }}
          steppers
          minValue={1}
          maxValue={Math.max(1, maxCopies)}
          step={1}
          value={slot.count}
          onChange={(count) => Number.isFinite(count) && onChange({ count: Math.round(count) })}
        />
        <IconButton label={`Remove ${name}`} isDisabled={!removable} onPress={onRemove}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <Disclosure className="split-line-brief">
        <Heading level={5}>
          <Button slot="trigger" className="split-line-brief-toggle">
            <ChevronRight size={14} aria-hidden="true" />
            Focus
          </Button>
        </Heading>
        <DisclosurePanel>
          <TextField
            className="field"
            aria-label={`Focus for ${name}`}
            value={slot.focus ?? ''}
            onChange={(focus) => onChange({ focus })}
          >
            <TextArea
              className="split-line-brief-text"
              rows={3}
              placeholder="What this one pays most attention to"
            />
          </TextField>
        </DisclosurePanel>
      </Disclosure>
      <SlotState problem={problem} note={note} />
    </li>
  );
};

type SlotSectionProps = {
  ticketKey: string;
  part: Part;
  lineup: CouncilLineup;
  problems: CouncilProposal['problems'];
  notes: CouncilProposal['notes'];
  onChange: (lineup: CouncilLineup) => void;
};

const SlotSection: FC<SlotSectionProps> = ({
  ticketKey,
  part,
  lineup,
  problems,
  notes,
  onChange,
}) => {
  const heading = useId();
  const slots = lineup[part];

  return (
    <section className="council-role" aria-labelledby={heading}>
      <h4 id={heading} className="council-role-heading">
        {ROLE_HEADINGS[MEMBER_ROLES[part]]}
      </h4>
      <ol className="split-lines">
        {slots.map((slot, index) => (
          <SlotRow
            key={slot.id}
            ticketKey={ticketKey}
            part={part}
            slot={slot}
            number={index + 1}
            maxCopies={copiesLimit(lineup, part, slot.id)}
            removable={slots.length > 1}
            problem={problems.find((item) => item.slot === slot.id)?.problem}
            note={notes?.find((item) => item.slot === slot.id)?.note}
            onChange={(change) => onChange(changeSlot(lineup, part, slot.id, change))}
            onRemove={() => onChange(removeSlot(lineup, part, slot.id))}
          />
        ))}
      </ol>
      {canAddSlot(lineup, part) && (
        <Button
          className="button button-quiet split-add"
          onPress={() => onChange(addSlot(lineup, part))}
        >
          <Plus size={15} aria-hidden="true" />
          {ADD_LABELS[part]}
        </Button>
      )}
    </section>
  );
};

type ApplySectionProps = Omit<SlotSectionProps, 'part'>;

const ApplySection: FC<ApplySectionProps> = ({ ticketKey, lineup, problems, notes, onChange }) => {
  const heading = useId();
  const { apply } = lineup;
  const change = (slot: SlotChange) => onChange(changeApply(lineup, slot));
  const problem = problems.find((item) => item.slot === apply?.id)?.problem;
  const note = notes?.find((item) => apply && item.slot === apply.id)?.note;

  if (lineup.mode !== 'changes') return null;

  return (
    <section className="council-role" aria-labelledby={heading}>
      <h4 id={heading} className="council-role-heading">
        Apply
      </h4>
      {apply ? (
        <ol className="split-lines">
          <li className="split-line council-slot">
            <div className="split-line-choices" role="group" aria-label="Apply">
              <span className="council-slot-name">Apply</span>
              <AgentChoice
                ticketKey={ticketKey}
                label="Agent for Apply"
                slot={apply}
                onChange={change}
              />
              <ModelChoiceChips
                ticketKey={ticketKey}
                line={{ title: 'Apply', model: apply.model }}
                placeholder="Default model"
                onChange={change}
              />
              <IconButton label="Remove Apply" onPress={() => onChange(removeApply(lineup))}>
                <X size={16} aria-hidden="true" />
              </IconButton>
            </div>
            <SlotState problem={problem} note={note} />
          </li>
        </ol>
      ) : (
        <Button
          className="button button-quiet split-add"
          onPress={() => onChange(addApply(lineup))}
        >
          <Plus size={15} aria-hidden="true" />
          Add an Apply agent
        </Button>
      )}
    </section>
  );
};

type CouncilHeadProps = { id: string; proposal: CouncilProposal };

const CouncilHead: FC<CouncilHeadProps> = ({ id, proposal }) => (
  <header className="council-card-head">
    <h3 id={id} className="split-card-heading">
      <Users size={16} aria-hidden="true" />
      Council: {proposal.council}
    </h3>
    <span className="badge">{MODE_LABELS[proposal.lineup.mode]}</span>
    <span className="council-card-path">{proposal.path}</span>
  </header>
);

type CouncilCardProps = { ticketKey: string; proposal: CouncilProposal };

export const CouncilCard: FC<CouncilCardProps> = ({ ticketKey, proposal }) => {
  const heading = useId();
  const draft = useCouncilDraft(ticketKey, proposal);
  const dismiss = useDismissCouncil(ticketKey);
  const { edit } = draft;
  const update = (change: Partial<Omit<EditCouncil, 'id'>>) => draft.change({ ...edit, ...change });

  const sectionProps = {
    ticketKey,
    lineup: edit.lineup,
    problems: proposal.problems,
    notes: proposal.notes,
    onChange: (lineup: CouncilLineup) => update({ lineup }),
  };

  return (
    <section
      className="split-card council-card"
      aria-labelledby={heading}
      {...{ [VIM.pane]: true }}
    >
      <CouncilHead id={heading} proposal={proposal} />
      {proposal.notes
        ?.filter(({ slot }) => !slot)
        .map(({ note }, index) => (
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Two members can have the same note, and the order is fixed.
          <p key={index} className="split-line-readiness">
            {note}
          </p>
        ))}
      <TextField className="field" value={edit.request} onChange={(request) => update({ request })}>
        <Label>Request</Label>
        <TextArea className="split-line-brief-text" rows={2} />
      </TextField>
      <SlotSection part="workers" {...sectionProps} />
      <SlotSection part="reviewers" {...sectionProps} />
      <ApplySection {...sectionProps} />
      <CheckboxField
        isSelected={edit.lineup.digest}
        onChange={(digest) => update({ lineup: { ...edit.lineup, digest } })}
      >
        <CheckboxButton className="checkbox">
          <span className="checkbox-indicator" aria-hidden="true">
            <Check size={14} />
          </span>
          Give reviewers a short digest of this conversation
        </CheckboxButton>
      </CheckboxField>
      {draft.problem && <ErrorNotice>{draft.problem}</ErrorNotice>}
      <div className="split-card-foot">
        <Button
          className="button button-primary"
          isDisabled={draft.starting || draft.invalid || proposal.problems.length > 0}
          onPress={() => void draft.begin()}
        >
          {startLabel(edit.lineup)}
        </Button>
        <Button
          className="button button-quiet"
          isDisabled={dismiss.isPending}
          onPress={() => dismiss.mutate(edit.id)}
        >
          Dismiss
        </Button>
      </div>
    </section>
  );
};
