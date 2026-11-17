import { useQuery } from '@tanstack/react-query';
import type {
  CouncilLineup,
  CouncilProposal,
  CouncilSlot,
  EditCouncil,
} from '@visor/shared/council';
import { Button, IconButton, TextArea } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { UnitNumberField } from '@visor/ui/UnitNumberField';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Bot, Check, ChevronRight, Plus, Users, X } from 'lucide-react';
import { type FC, useId } from 'react';
import {
  Checkbox,
  Disclosure,
  DisclosurePanel,
  Heading,
  Label,
  TextField,
} from 'react-aria-components';

import { agentDefinitionsOptions } from '@/web/conversation/mentions/agent-definitions';
import { ChoiceChip, ModelChoiceChips } from '@/web/orchestration/LineChoices';

import { useDismissCouncil } from './council-api';
import {
  addApply,
  addSlot,
  canAddSlot,
  changeApply,
  changeSlot,
  copiesLimit,
  removeApply,
  removeSlot,
  type Role,
  type SlotChange,
  startLabel,
} from './lineup';
import { useCouncilDraft } from './useCouncilDraft';
import '@/web/orchestration/assets/split-card.css';
import '@/web/settings/assets/checkbox.css';
import './assets/council.css';

// A definition's name is its file's, so it can't hold a slash.
const GENERAL = '/general';

const NAMES: Record<Role, { one: string; heading: string; add: string }> = {
  workers: { one: 'Worker', heading: 'Workers', add: 'Add a worker' },
  reviewers: { one: 'Reviewer', heading: 'Reviewers', add: 'Add a reviewer' },
};

type AgentChoiceProps = {
  label: string;
  slot: CouncilSlot;
  onChange: (change: SlotChange) => void;
};

// The conversation's subagents, and a slot's own when this instance doesn't have it, so it still
// reads by name beside its problem.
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

type SlotRowProps = {
  ticketKey: string;
  part: Role;
  slot: CouncilSlot;
  number: number;
  maxCopies: number;
  removable: boolean;
  problem?: string;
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
  onChange,
  onRemove,
}) => {
  const name = `${NAMES[part].one} ${number}`;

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
      {problem && (
        <p className="split-line-readiness" data-state="blocked">
          {problem}
        </p>
      )}
    </li>
  );
};

type SlotSectionProps = {
  ticketKey: string;
  part: Role;
  lineup: CouncilLineup;
  problems: CouncilProposal['problems'];
  onChange: (lineup: CouncilLineup) => void;
};

const SlotSection: FC<SlotSectionProps> = ({ ticketKey, part, lineup, problems, onChange }) => {
  const heading = useId();
  const slots = lineup[part];

  return (
    <section className="council-role" aria-labelledby={heading}>
      <h4 id={heading} className="council-role-heading">
        {NAMES[part].heading}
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
          {NAMES[part].add}
        </Button>
      )}
    </section>
  );
};

type ApplySectionProps = Omit<SlotSectionProps, 'part'>;

// A council that makes changes names who carries out the reviewers' plan, or leaves it to a
// general helper: one agent, no copies.
const ApplySection: FC<ApplySectionProps> = ({ ticketKey, lineup, problems, onChange }) => {
  const heading = useId();
  const { apply } = lineup;
  const change = (slot: SlotChange) => onChange(changeApply(lineup, slot));
  const problem = problems.find((item) => item.slot === apply?.id)?.problem;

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
                line={{ title: 'Apply', model: apply.model }}
                placeholder="Default model"
                onChange={change}
              />
              <IconButton label="Remove Apply" onPress={() => onChange(removeApply(lineup))}>
                <X size={16} aria-hidden="true" />
              </IconButton>
            </div>
            {problem && (
              <p className="split-line-readiness" data-state="blocked">
                {problem}
              </p>
            )}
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
    <span className="badge">
      {proposal.lineup.mode === 'changes' ? 'Makes changes' : 'Review only'}
    </span>
    <span className="council-card-path">{proposal.path}</span>
  </header>
);

type CouncilCardProps = { ticketKey: string; proposal: CouncilProposal };

/**
 * The council the owner asked for, above the composer until they start or dismiss it: the request,
 * and who works and reviews on which model, each theirs to change.
 */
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
    onChange: (lineup: CouncilLineup) => update({ lineup }),
  };

  return (
    <section
      className="split-card council-card"
      aria-labelledby={heading}
      {...{ [VIM.pane]: true }}
    >
      <CouncilHead id={heading} proposal={proposal} />
      <TextField className="field" value={edit.request} onChange={(request) => update({ request })}>
        <Label>Request</Label>
        <TextArea className="split-line-brief-text" rows={2} />
      </TextField>
      <SlotSection part="workers" {...sectionProps} />
      <SlotSection part="reviewers" {...sectionProps} />
      <ApplySection {...sectionProps} />
      <Checkbox
        className="settings-checkbox"
        isSelected={edit.lineup.digest}
        onChange={(digest) => update({ lineup: { ...edit.lineup, digest } })}
      >
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} />
        </span>
        Give reviewers a short digest of this conversation
      </Checkbox>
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
