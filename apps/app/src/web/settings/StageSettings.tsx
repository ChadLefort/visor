import { useSelector } from '@tanstack/react-form';
import { CatchBoundary } from '@tanstack/react-router';
import type { JiraBoard } from '@visor/shared/jira-panel';
import { DEFAULT_WORKFLOW, type WorkflowConfig } from '@visor/shared/workflow-config';
import { BottomSheet } from '@visor/ui/bottom-sheet/BottomSheet';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftProblem, onDraftSubmit } from '@visor/ui/form';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { FileDown, FileUp, RotateCcw } from 'lucide-react';
import { type FC, lazy, Suspense, useState } from 'react';
import { FileTrigger, Form, Switch } from 'react-aria-components';

import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';

import { MoveToStatuses } from './MoveToStatuses';
import type { SectionProps } from './sections';
import { StageCanvasSkeleton } from './StageCanvasFrame';
import { StageForm } from './StageForm';
import { StageList } from './StageList';
import {
  addStage,
  firstPicked,
  readWorkflowFile,
  stageLabel,
  WORKFLOW_FILE_LIMIT,
  WORKFLOW_FILE_TOO_BIG,
  workflowFile,
} from './workflow-draft';
import {
  useFieldError,
  useWorkflowForm,
  type WorkflowForm,
  type WorkflowFormState,
} from './workflow-form';
import './assets/stage-settings.css';

// The canvas and React Flow load only with this page, and the canvas's place is kept until they have.
const StageCanvas = lazy(() =>
  import('./StageCanvas').then((module) => ({ default: module.StageCanvas })),
);

// A canvas that fails shows nothing itself; the list takes its place.
const NoCanvas = () => null;

// Saves the form as a file Import reads back, named for what it is.
const download = (text: string) => {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));

  link.href = url;
  link.download = 'visor-workflow.json';
  link.click();
  URL.revokeObjectURL(url);
};

type FileActionsProps = {
  form: WorkflowForm;
  fill: (workflow: WorkflowConfig) => void;
  disabled: boolean;
};

// Importing or picking the default fills the form, which Save then keeps; Export saves the form.
const FileActions: FC<FileActionsProps> = ({ form, fill, disabled }) => {
  const [problem, setProblem] = useState<string>();

  const pick = async (files: FileList | null) => {
    const file = files?.[0];

    if (!file) return;

    // A file this big can't be a workflow, so it isn't read.
    const read =
      file.size > WORKFLOW_FILE_LIMIT
        ? { error: WORKFLOW_FILE_TOO_BIG }
        : readWorkflowFile(await file.text());

    setProblem('error' in read ? read.error : undefined);

    if ('workflow' in read) fill(read.workflow);
  };

  return (
    // A pane of its own, like the stages and the form below, which Ctrl+K reaches from them.
    <fieldset
      className="settings-section"
      data-setting-id="stages.file"
      data-vim-pane
      data-vim-controls
    >
      <legend>Workflow stages</legend>
      <p className="settings-section-description">
        The stages coding work runs through, in order. Pick a stage to change it. Visor&apos;s own
        rules stay: agents never merge, deploy or push the default branch. Importing a workflow file
        fills in the form, and Save keeps it. Changes apply to work that hasn&apos;t finished its
        first stage yet; work past it keeps the stages it planned.
      </p>
      <div className="settings-actions">
        <FileTrigger
          acceptedFileTypes={['application/json', '.json']}
          onSelect={(files) => void pick(files)}
        >
          <Button className="button button-quiet" isDisabled={disabled}>
            <FileUp size={16} aria-hidden="true" />
            Import workflow file
          </Button>
        </FileTrigger>
        <Button
          className="button button-quiet"
          onPress={() => download(workflowFile(form.state.values))}
        >
          <FileDown size={16} aria-hidden="true" />
          Export workflow file
        </Button>
        <Button
          className="button button-quiet"
          isDisabled={disabled}
          onPress={() => {
            setProblem(undefined);
            fill(DEFAULT_WORKFLOW);
          }}
        >
          <RotateCcw size={16} aria-hidden="true" />
          Use the default workflow
        </Button>
      </div>
      {problem && <ErrorNotice>{problem}</ErrorNotice>}
    </fieldset>
  );
};

type PipelineProps = Pick<WorkflowFormState, 'form' | 'setStages'> & { disabled: boolean };

/**
 * The stages and the picked one's form. Where there's room for six stages to a row, they're drawn
 * on a canvas with the form below; narrower, and while the canvas loads, they're a rail beside or
 * above the form. On a phone the form opens in a sheet over the rail.
 */
const Pipeline: FC<PipelineProps> = ({ form, setStages, disabled }) => {
  const stages = useSelector(form.store, ({ values }) => values.stages);
  const listError = useFieldError(form, 'stages');
  const mobile = useIsMobile();
  const [picked, setPicked] = useState(() => firstPicked(form.state.values));
  const [sheet, setSheet] = useState(false);
  const [canvasFailed, setCanvasFailed] = useState(false);
  // A stage that's gone, like after Import or Discard, gives way to the first.
  const found = stages.findIndex((stage) => stage.id === picked);
  const index = Math.max(found, 0);
  const current = stages[index];

  const open = (id: string) => {
    setPicked(id);
    setSheet(mobile);
  };

  const add = () => {
    const added = addStage(stages);

    setStages(added.stages);
    open(added.id);
  };

  const stageForm = (
    <StageForm
      form={form}
      setStages={setStages}
      index={index}
      disabled={disabled}
      onPick={open}
      inSheet={mobile}
    />
  );

  const list = (
    <StageList
      stages={stages}
      picked={current?.id}
      onPick={open}
      onAdd={add}
      disabled={disabled}
      error={listError}
    />
  );

  return (
    <div className="stage-pipeline">
      {mobile || canvasFailed ? (
        list
      ) : (
        <CatchBoundary
          getResetKey={() => 'canvas'}
          errorComponent={NoCanvas}
          onCatch={() => setCanvasFailed(true)}
        >
          <Suspense fallback={<StageCanvasSkeleton stages={stages} fallback={list} />}>
            <StageCanvas
              stages={stages}
              picked={current?.id}
              onPick={open}
              setStages={setStages}
              onAdd={add}
              disabled={disabled}
              error={listError}
              fallback={list}
            />
          </Suspense>
        </CatchBoundary>
      )}
      {mobile ? (
        <BottomSheet
          title={current ? stageLabel(current) : 'Stage'}
          isOpen={sheet && Boolean(current)}
          onOpenChange={setSheet}
          contentClassName="stage-sheet"
        >
          {stageForm}
        </BottomSheet>
      ) : (
        stageForm
      )}
    </div>
  );
};

type PullRequestsAndJiraProps = { form: WorkflowForm; board: JiraBoard; disabled: boolean };

const PullRequestsAndJira: FC<PullRequestsAndJiraProps> = ({ form, board, disabled }) => {
  return (
    <fieldset className="settings-section" data-setting-id="stages.jira">
      <legend>Pull requests and Jira</legend>
      <form.Field name="draft">
        {(field) => (
          <Switch
            className="switch"
            isSelected={field.state.value}
            onChange={field.handleChange}
            isDisabled={disabled}
            data-setting-id="stages.draft"
            data-setting-field
          >
            <span className="settings-switch-label" data-setting-label>
              <strong>Open pull requests as drafts</strong>
              <span>You mark them ready for review.</span>
            </span>
            <span className="switch-track" aria-hidden="true" />
          </Switch>
        )}
      </form.Field>
      <MoveToStatuses form={form} board={board} disabled={disabled} />
    </fieldset>
  );
};

type SaveBarProps = {
  form: WorkflowForm;
  save: WorkflowFormState['save'];
  changed: boolean;
  disabled: boolean;
  onDiscard: () => void;
};

const saveStatus = (pending: boolean, changed: boolean) => {
  if (pending) return 'Saving…';

  return changed ? 'Unsaved changes' : 'Workflow saved.';
};

// The workflow saves on its own, so it has a bar of its own, kept in view like the page's one.
const WorkflowSaveBar: FC<SaveBarProps> = ({ form, save, changed, disabled, onDiscard }) => {
  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const problem = useSelector(form.store, (state) => draftProblem(state, state.errors[0]));

  if (!changed && !pending && !save.isSuccess) return null;

  return (
    <div className="settings-save" role="region" aria-label="Save workflow" {...PINNED_BAR}>
      <span className="settings-save-status" role="status">
        {saveStatus(pending, changed)}
      </span>
      {changed && problem && <ErrorNotice>{problem}</ErrorNotice>}
      <div className="settings-actions">
        <Button
          className="button button-quiet"
          isDisabled={!changed || pending}
          onPress={onDiscard}
        >
          Discard
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!canSubmit || disabled}>
          {pending ? 'Saving...' : 'Save workflow'}
        </Button>
      </div>
    </div>
  );
};

/** The workflow's stages, what each tells the agent and enforces, pull requests and Jira moves. */
export const StageSettings: FC<SectionProps> = (props) => {
  const { form, fill, setStages, save, changed, pageDraft } = useWorkflowForm(props);
  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const disabled = pending || pageDraft;

  return (
    <Form className="settings-form" onSubmit={onDraftSubmit(form)}>
      <FileActions form={form} fill={fill} disabled={disabled} />
      <Pipeline form={form} setStages={setStages} disabled={disabled} />
      <PullRequestsAndJira form={form} board={props.value.jiraBoard} disabled={disabled} />
      {pageDraft && (
        <p className="notice" role="status">
          Save or discard your other changes to edit the workflow.
        </p>
      )}
      <WorkflowSaveBar
        form={form}
        save={save}
        changed={changed}
        disabled={disabled}
        onDiscard={() => fill()}
      />
    </Form>
  );
};
