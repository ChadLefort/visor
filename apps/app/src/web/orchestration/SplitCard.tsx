import type { Split, SplitLine } from '@visor/shared/orchestration';
import type { Ticket } from '@visor/shared/types';
import { Button, IconButton, Input, TextArea } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, GitFork, Plus, X } from 'lucide-react';
import { type FC, useId, useState } from 'react';
import { Disclosure, DisclosurePanel, Form, Heading, TextField } from 'react-aria-components';

import { InstancePicker } from './InstancePicker';
import { type LineReadiness, useLineReadiness } from './line-readiness';
import { ModelChoiceChips, ProjectChoice, WorkflowChoice } from './LineChoices';
import { startLabel } from './runs';
import { addLine, canAddLine, canRemoveLine, changeLine, removeLine } from './split-lines';
import { StopsAfterChoice } from './StopsAfterChoice';
import { useSplitDraft } from './useSplitDraft';
import './assets/split-card.css';

type LineRowProps = {
  line: SplitLine;
  number: number;
  orchestrator: Ticket;
  /** A chat's line, which stops after a stage its card shows. */
  chat: boolean;
  removable: boolean;
  readiness?: LineReadiness;
  onChange: (change: Partial<Omit<SplitLine, 'id'>>) => void;
  onRemove: () => void;
};

type LineChoicesProps = Pick<LineRowProps, 'line' | 'orchestrator' | 'chat' | 'onChange'>;

// Where the line works. In a chat, another project, workflow or instance stops where it does.
const LineChoiceChips: FC<LineChoicesProps> = ({ line, orchestrator, chat, onChange }) => {
  const where = (change: Partial<Omit<SplitLine, 'id'>>) =>
    onChange(chat ? { ...change, stopsAfter: undefined } : change);

  return (
    <div className="split-line-choices" role="group" aria-label={`Where ${line.title} works`}>
      <ProjectChoice line={line} orchestrator={orchestrator} onChange={where} />
      <WorkflowChoice line={line} onChange={where} />
      {chat && <StopsAfterChoice line={line} home={orchestrator.repository} onChange={onChange} />}
      <ModelChoiceChips line={line} onChange={onChange} />
      <InstancePicker line={line} orchestrator={orchestrator} onChange={where} />
    </div>
  );
};

const LineRow: FC<LineRowProps> = ({
  line,
  number,
  orchestrator,
  chat,
  removable,
  readiness,
  onChange,
  onRemove,
}) => (
  <li className="split-line">
    <div className="split-line-head">
      <TextField
        aria-label={`Part ${number} title`}
        className="field split-line-title"
        value={line.title}
        onChange={(title) => onChange({ title })}
      >
        <Input />
      </TextField>
      <IconButton label={`Remove ${line.title}`} isDisabled={!removable} onPress={onRemove}>
        <X size={16} aria-hidden="true" />
      </IconButton>
    </div>
    <Disclosure className="split-line-brief">
      <Heading level={4}>
        <Button slot="trigger" className="split-line-brief-toggle">
          <ChevronRight size={14} aria-hidden="true" />
          Brief
        </Button>
      </Heading>
      <DisclosurePanel>
        <TextField
          className="field"
          aria-label={`Brief for ${line.title}`}
          value={line.brief}
          onChange={(brief) => onChange({ brief })}
        >
          <TextArea className="split-line-brief-text" rows={4} />
        </TextField>
      </DisclosurePanel>
    </Disclosure>
    <LineChoiceChips line={line} orchestrator={orchestrator} chat={chat} onChange={onChange} />
    {readiness && (
      <p className="split-line-readiness" data-state={readiness.state}>
        {readiness.text}
      </p>
    )}
  </li>
);

type AddLineProps = { onAdd: (line: Pick<SplitLine, 'title' | 'brief'>) => void };

// A new part needs a title and a brief before it joins the others.
const AddLine: FC<AddLineProps> = ({ onAdd }) => {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');

  if (!adding)
    return (
      <Button className="button button-quiet split-add" onPress={() => setAdding(true)}>
        <Plus size={15} aria-hidden="true" />
        Add a part
      </Button>
    );

  return (
    <Form
      className="split-add-form"
      aria-label="New part"
      validationBehavior="aria"
      onSubmit={(event) => {
        event.preventDefault();
        onAdd({ title: title.trim(), brief: brief.trim() });
        setAdding(false);
        setTitle('');
        setBrief('');
      }}
    >
      <TextField
        className="field"
        aria-label="Title of the new part"
        value={title}
        onChange={setTitle}
        autoFocus
      >
        <Input placeholder="Title" />
      </TextField>
      <TextField
        className="field"
        aria-label="Brief for the new part"
        value={brief}
        onChange={setBrief}
      >
        <TextArea className="split-line-brief-text" rows={3} placeholder="What it does" />
      </TextField>
      <div className="split-add-actions">
        <Button type="submit" className="button" isDisabled={!title.trim() || !brief.trim()}>
          Add
        </Button>
        <Button className="button button-quiet" onPress={() => setAdding(false)}>
          Cancel
        </Button>
      </div>
    </Form>
  );
};

type SplitCardProps = { orchestrator: Ticket; split: Split };

type HeldStartProps = {
  lines: readonly SplitLine[];
  readiness: Map<string, LineReadiness | undefined>;
};

// Why Start waits, beside it: a part whose instance can't take it, or one still being asked.
const HeldStart: FC<HeldStartProps> = ({ lines, readiness }) => {
  const blocked = lines.find((line) => readiness.get(line.id)?.state === 'blocked');
  const checking = lines.find((line) => readiness.get(line.id)?.state === 'checking');

  if (blocked)
    return (
      <p className="split-card-held" role="status" data-state="blocked">
        "{blocked.title}" can't start yet. {readiness.get(blocked.id)?.text}
      </p>
    );

  if (!checking) return null;

  return (
    <p className="split-card-held" role="status">
      {readiness.get(checking.id)?.text}
    </p>
  );
};

const holdsStart = (readiness: Map<string, LineReadiness | undefined>) =>
  [...readiness.values()].some((item) => item?.state === 'blocked' || item?.state === 'checking');

/**
 * The split the agent proposed, above the composer until the owner starts it: one part per run,
 * each one's title, brief, project, workflow and model theirs to change, while they can still
 * reply to ask for another split.
 */
export const SplitCard: FC<SplitCardProps> = ({ orchestrator, split }) => {
  const heading = useId();
  const proposed = split.proposal?.lines ?? [];
  const draft = useSplitDraft(orchestrator.key, proposed);
  const { lines } = draft;
  const more = split.runs.length > 0;
  const used = split.runs.map((run) => run.line);
  const readiness = useLineReadiness(lines, orchestrator.repository);
  const chat = split.mode === 'chat';

  if (!proposed.length) return null;

  return (
    <section className="split-card" aria-labelledby={heading} {...{ [VIM.pane]: true }}>
      <h3 id={heading} className="split-card-heading">
        <GitFork size={16} aria-hidden="true" />
        {chat
          ? 'Start runs from this chat'
          : more
            ? 'More runs for this split'
            : 'Split into separate conversations'}
      </h3>
      {chat && (
        <p className="split-card-note">
          This chat stays a chat. Each run stops where its line says and reports back here.
        </p>
      )}
      <ol className="split-lines">
        {lines.map((line, index) => (
          <LineRow
            key={line.id}
            line={line}
            number={index + 1}
            orchestrator={orchestrator}
            chat={chat}
            removable={canRemoveLine(lines)}
            readiness={readiness.get(line.id)}
            onChange={(change) => draft.change(changeLine(lines, line.id, change))}
            onRemove={() => draft.change(removeLine(lines, line.id))}
          />
        ))}
      </ol>
      {canAddLine(lines) && <AddLine onAdd={(line) => draft.change(addLine(lines, line, used))} />}
      {draft.problem && <ErrorNotice>{draft.problem}</ErrorNotice>}
      <div className="split-card-foot">
        <Button
          className="button button-primary"
          isDisabled={draft.starting || draft.invalid || holdsStart(readiness)}
          onPress={() => void draft.begin()}
        >
          {startLabel(lines.length, more, chat)}
        </Button>
        <HeldStart lines={lines} readiness={readiness} />
        <p className="split-card-hint">Or reply to change the split</p>
      </div>
    </section>
  );
};
