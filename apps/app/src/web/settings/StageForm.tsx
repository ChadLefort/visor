import { useSelector } from '@tanstack/react-form';
import { STAGE_INSTRUCTIONS_LIMIT } from '@visor/shared/workflow-config';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ArrowDown, ArrowUp, Check, Copy, Trash2 } from 'lucide-react';
import { type FC, use, useId, useState } from 'react';
import {
  FieldError,
  Label,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

import { LazyCodeField } from '@/web/shared/code-field/LazyCodeField';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';

import { stageSteps } from './stage-lanes';
import { StageCouncil } from './StageCouncil';
import { StageKindFields } from './StageKindFields';
import {
  canMove,
  duplicateStage,
  makesWorktree,
  moveStage,
  removeStage,
  returnChoices,
  setStageRule,
  type StageDraft,
  stageLabel,
  type StageRule,
  stagesBase,
  stagesOf,
  type WorkflowSlot,
} from './workflow-draft';
import { type SetStages, useFieldError, type WorkflowForm } from './workflow-form';
import { WorkflowSaveContext } from './workflow-save';

type StageFormProps = {
  form: WorkflowForm;
  setStages: SetStages;
  /** The workflow the stage is in: the default, or the one at this place beside it. */
  at: WorkflowSlot;
  /** The stage's place in the workflow. */
  index: number;
  disabled: boolean;
  /** Picks another stage, like the copy Duplicate makes. */
  onPick: (id: string) => void;
  /** Leaves out the heading, for a sheet that has the stage's name as its own. */
  inSheet?: boolean;
};

type StagePartProps = Omit<StageFormProps, 'onPick' | 'inSheet'>;

const useStages = (form: WorkflowForm, at: WorkflowSlot) =>
  useSelector(form.store, ({ values }) => stagesOf(values, at));

// The switches, as the owner reads them, for what Visor enforces in the stage.
const RULES: { rule: StageRule; label: string; hint: string }[] = [
  {
    rule: 'enabled',
    label: 'Run this stage',
    hint: 'Off keeps it in the pipeline without running it.',
  },
  {
    rule: 'readOnly',
    label: 'Read-only',
    hint: 'No file edits, commands that change things, or worktree.',
  },
  {
    rule: 'skippable',
    label: 'The first stage can leave it out',
    hint: 'For work that does not need it, like a fix with nothing to reproduce.',
  },
  {
    rule: 'requiresApproval',
    label: 'Wait for approval in Auto',
    hint: 'Pause for your approval before this stage starts, even in Auto mode.',
  },
  {
    rule: 'requiresPullRequest',
    label: 'Needs a pull request to finish',
    hint: 'The stage cannot be reported done until a pull request is linked.',
  },
  {
    rule: 'movesJira',
    label: 'Jira tickets can move here',
    hint: 'The agent may move the ticket to an allowed status.',
  },
];

type ActionsProps = StagePartProps & { stage: StageDraft; onPick: (id: string) => void };

// Move, Duplicate and Remove, which change the stages as a whole.
const StageActions: FC<ActionsProps> = (props) => {
  const { form, setStages, at, index, stage, disabled, onPick } = props;
  const stages = useStages(form, at);

  return (
    <div className="stage-form-actions" role="group" aria-label="Stage actions">
      <IconButton
        label="Move earlier"
        isDisabled={disabled || !canMove(stages, stage.id, -1)}
        onPress={() => setStages(moveStage(stages, stage.id, -1))}
      >
        <ArrowUp size={16} aria-hidden="true" />
      </IconButton>
      <IconButton
        label="Move later"
        isDisabled={disabled || !canMove(stages, stage.id, 1)}
        onPress={() => setStages(moveStage(stages, stage.id, 1))}
      >
        <ArrowDown size={16} aria-hidden="true" />
      </IconButton>
      <Button
        className="button button-quiet"
        isDisabled={disabled || Boolean(stage.lane)}
        onPress={() => {
          const copied = duplicateStage(stages, stage.id);

          setStages(copied.stages);
          onPick(copied.id);
        }}
      >
        <Copy size={16} aria-hidden="true" />
        Duplicate
      </Button>
      <Button
        className="button button-danger"
        isDisabled={disabled || stages.length === 1 || Boolean(stage.lane)}
        onPress={() => {
          const rest = removeStage(stages, stage.id);
          const next = rest[Math.min(index, rest.length - 1)];

          setStages(rest);

          if (next) onPick(next.id);
        }}
      >
        <Trash2 size={16} aria-hidden="true" />
        Remove
      </Button>
    </div>
  );
};

// What the stage means for the work, like that every task starts here.
const StageNotes: FC<{ stages: readonly StageDraft[]; index: number }> = ({ stages, index }) => {
  const stage = stages[index];
  const first = stages.find((each) => each.enabled);

  return (
    <>
      {stage && first?.id === stage.id && (
        <p className="stage-form-note">
          Every task starts here. This stage plans the work and can leave out later stages that
          allow it.
        </p>
      )}
      {stage && makesWorktree(stages, index) && (
        <p className="stage-form-note">
          The worktree is created when this stage begins, because it is the first one that can
          change files.
        </p>
      )}
    </>
  );
};

const StageName: FC<StagePartProps> = ({ form, at, index, disabled }) => {
  const name = `${stagesBase(at)}[${index}].name` as const;
  const error = useFieldError(form, name);

  return (
    <form.Field name={name}>
      {(control) => (
        <TextField
          className="field"
          value={control.state.value}
          onChange={control.handleChange}
          isDisabled={disabled}
          isInvalid={Boolean(error)}
          data-setting-field
        >
          <Label>Name</Label>
          <Input className="stage-form-name" data-sheet-autofocus="false" />
          <FieldError>{error}</FieldError>
        </TextField>
      )}
    </form.Field>
  );
};

const SHELL = { id: 'bash', label: 'Shell' };

// Twice the most the workflow takes, 20 commands of up to 500 characters on a line each.
const COMMANDS_LENGTH_BOUND = 2 * 20 * 501;

// Each line one command, colored as shell, with its error under it as the other fields show theirs.
const StageCommands: FC<StagePartProps> = ({ form, at, index, disabled }) => {
  const name = `${stagesBase(at)}[${index}].commands` as const;
  const error = useFieldError(form, name);
  const hintId = useId();
  const errorId = useId();

  return (
    <div className="field" data-setting-id="stages.commands" data-setting-field>
      <form.Field name={name}>
        {(control) => (
          <LazyCodeField
            label="Commands that check the work"
            value={control.state.value}
            onChange={control.handleChange}
            language={SHELL}
            placeholder="bun run check"
            isDisabled={disabled}
            isInvalid={Boolean(error)}
            describedBy={error ? `${hintId} ${errorId}` : hintId}
            // Typing past the limits shows the workflow's own error under the field, as the
            // textarea did; this only bounds a paste.
            maxLength={COMMANDS_LENGTH_BOUND}
          />
        )}
      </form.Field>
      <p className="field-description" id={hintId}>
        One per line, like bun run check. The stage names them to the agent.
      </p>
      {error && (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
};

// What the agent is told, in the Markdown editor the other prompts use, so the skill and command
// names it backticks read as code while it's written.
const StageInstructions: FC<StagePartProps> = ({ form, at, index, disabled }) => {
  const name = `${stagesBase(at)}[${index}].instructions` as const;
  const error = useFieldError(form, name);
  // A stage with instructions opens them on Preview; a new or empty one on Write.
  const [preview] = useState(() => Boolean(form.getFieldValue(name).trim()));
  const save = use(WorkflowSaveContext);

  return (
    <div className="stage-form-instructions" data-setting-field>
      <form.Field name={name}>
        {(control) => (
          <LazyMarkdownEditor
            label="What the agent is told"
            value={control.state.value}
            onChange={control.handleChange}
            isDisabled={disabled}
            // Typing past the limit shows the workflow's own error under the field, as the
            // textarea did, rather than stopping at it without a word; this only bounds a paste.
            maxLength={STAGE_INSTRUCTIONS_LIMIT * 2}
            defaultPreview={preview}
            save={save}
          />
        )}
      </form.Field>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </div>
  );
};

const StageRules: FC<StagePartProps> = ({ form, setStages, at, index, disabled }) => {
  const stages = useStages(form, at);
  const stage = stages[index];
  const base = stagesBase(at);
  const skippable = useFieldError(form, `${base}[${index}].skippable`);
  const pullRequest = useFieldError(form, `${base}[${index}].requiresPullRequest`);
  const jira = useFieldError(form, `${base}[${index}].movesJira`);
  const headingId = useId();

  if (!stage) return null;

  const errors: Partial<Record<StageRule, string>> = {
    skippable,
    requiresPullRequest: pullRequest,
    movesJira: jira,
  };

  return (
    <div
      className="stage-form-rules"
      role="group"
      aria-labelledby={headingId}
      data-setting-id="stages.rules"
    >
      <h3 id={headingId}>What Visor enforces here</h3>
      {RULES.map(({ rule, label, hint }) => (
        <div key={rule} className="stage-form-rule">
          <Switch
            className="switch"
            isSelected={Boolean(stage[rule])}
            isDisabled={disabled}
            onChange={(on) => setStages(setStageRule(stages, stage.id, rule, on))}
            data-setting-field
          >
            <span className="settings-switch-label" data-setting-label>
              <strong>{label}</strong>
              <span>{hint}</span>
            </span>
            <span className="switch-track" aria-hidden="true" />
          </Switch>
          {errors[rule] && <ErrorNotice>{errors[rule]}</ErrorNotice>}
        </div>
      ))}
    </div>
  );
};

const StageReturns: FC<StagePartProps> = ({ form, at, index, disabled }) => {
  const stages = useStages(form, at);
  const choices = returnChoices(stages, index);
  const returnsTo = `${stagesBase(at)}[${index}].returnsTo` as const;
  const error = useFieldError(form, returnsTo);
  const headingId = useId();

  return (
    <div
      className="stage-form-returns"
      role="group"
      aria-labelledby={headingId}
      data-setting-id="stages.returns"
    >
      <h3 id={headingId}>Can go back to</h3>
      <p className="settings-section-description">
        Earlier stages the agent may return to from here, like when a review finds real rework.
      </p>
      {choices.length === 0 ? (
        <p className="settings-section-description">
          No earlier stage can change files, so there is nothing to go back to.
        </p>
      ) : (
        <form.Field name={returnsTo}>
          {(field) => (
            <ToggleButtonGroup
              className="filter-chips"
              aria-labelledby={headingId}
              selectionMode="multiple"
              selectedKeys={field.state.value}
              isDisabled={disabled}
              onSelectionChange={(keys) =>
                // In the order the stages run, whatever order they were picked in.
                field.handleChange(choices.map((choice) => choice.id).filter((id) => keys.has(id)))
              }
            >
              {choices.map((choice) => (
                <ToggleButton
                  key={choice.id}
                  id={choice.id}
                  className="filter-chip stage-form-return"
                >
                  {({ isSelected }) => (
                    <>
                      {isSelected && <Check size={14} aria-hidden="true" />}
                      {stageLabel(choice)}
                    </>
                  )}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          )}
        </form.Field>
      )}
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </div>
  );
};

/**
 * The picked stage's form: its name, what the agent is told, the commands that check the work,
 * what Visor enforces there, its council and where it can go back to, with Move, Duplicate and
 * Remove.
 */
export const StageForm: FC<StageFormProps> = ({ onPick, inSheet = false, ...props }) => {
  const { form, at, index } = props;
  const stages = useStages(form, at);
  const stage = stages[index];
  const idError = useFieldError(form, `${stagesBase(at)}[${index}].id`);
  const laneError = useFieldError(form, `${stagesBase(at)}[${index}].lane`);
  const steps = stageSteps(stages);
  const headingId = useId();

  if (!stage) return null;

  return (
    <section
      className="stage-form"
      aria-labelledby={inSheet ? undefined : headingId}
      aria-label={inSheet ? stageLabel(stage) : undefined}
      data-setting-id="stages.stage"
      data-vim-pane
    >
      <header className="stage-form-header">
        {!inSheet && (
          <div className="stage-form-title">
            <h2 id={headingId}>{stageLabel(stage)}</h2>
            <span>
              Stage {steps[index]} of {Math.max(...steps)}
            </span>
          </div>
        )}
        <StageActions {...props} stage={stage} onPick={onPick} />
      </header>
      <StageNotes stages={stages} index={index} />
      {idError && <ErrorNotice>{idError}</ErrorNotice>}
      {laneError && <ErrorNotice>{laneError}</ErrorNotice>}
      <div className="stage-form-columns">
        <div className="stage-form-text">
          <StageName {...props} />
          {/* A stage of its own starts the editor over, with its own undo history. */}
          <StageInstructions key={stage.id} {...props} />
          {/* A stage of its own starts the field over too. */}
          <StageCommands key={`${stage.id}-commands`} {...props} />
        </div>
        <div className="stage-form-side">
          <StageKindFields {...props} />
          <StageRules {...props} />
          <StageCouncil {...props} />
          <StageReturns {...props} />
        </div>
      </div>
    </section>
  );
};
