import { useSelector } from '@tanstack/react-form';
import { CatchBoundary } from '@tanstack/react-router';
import type { JiraBoard } from '@visor/shared/jira-panel';
import {
  DEFAULT_WORKFLOW,
  DEFAULT_WORKFLOW_ID,
  namedWorkflows,
} from '@visor/shared/workflow-config';
import { BottomSheet } from '@visor/ui/bottom-sheet/BottomSheet';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { draftProblem, onDraftSubmit, submitDraft } from '@visor/ui/form';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { FileDown, FileUp, RotateCcw } from 'lucide-react';
import { type ComponentProps, type FC, lazy, Suspense, useState } from 'react';
import { FileTrigger, Form, Switch, TabPanel, Tabs } from 'react-aria-components';

import { PINNED_BAR } from '@/web/shared/layout/pinned-bar';
import type { EditorSave } from '@/web/shared/markdown-editor/editor-save';

import { MoveToStatuses } from './MoveToStatuses';
import type { SectionProps } from './sections';
import { CANVAS_MIN_WIDTH } from './stage-places';
import { StageCanvasSkeleton } from './StageCanvasFrame';
import { StageForm } from './StageForm';
import { StageList } from './StageList';
import { useFrameWidth } from './useFrameWidth';
import {
  addStage,
  firstPicked,
  readWorkflowFile,
  shippedWorkflow,
  stageLabel,
  stagesBase,
  stagesOf,
  WORKFLOW_FILE_LIMIT,
  WORKFLOW_FILE_TOO_BIG,
  workflowFile,
  type WorkflowSlot,
} from './workflow-draft';
import {
  type SetStages,
  useFieldError,
  useWorkflowForm,
  type WorkflowForm,
  type WorkflowFormState,
} from './workflow-form';
import { WorkflowSaveContext } from './workflow-save';
import { WorkflowPicker } from './WorkflowPicker';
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

type ResetProps = Pick<WorkflowFormState, 'fill'> & {
  at: WorkflowSlot;
  id: string;
  disabled: boolean;
  onReset: () => void;
};

// The default goes back to the workflow Visor ships, and a shipped one to its own stages. One the
// owner made has nothing to go back to.
const ResetWorkflow: FC<ResetProps> = ({ fill, at, id, disabled, onReset }) => {
  const shipped = at === undefined ? undefined : shippedWorkflow(id);

  if (at !== undefined && !shipped) return null;

  return (
    <Button
      className="button button-quiet"
      isDisabled={disabled}
      onPress={() => {
        onReset();

        // A workflow beside the default takes only the stages, under the default's rules.
        fill(shipped ? { ...DEFAULT_WORKFLOW, stages: shipped.stages } : DEFAULT_WORKFLOW, at);
      }}
    >
      <RotateCcw size={16} aria-hidden="true" />
      {shipped ? `Use the shipped ${shipped.name}` : 'Use the default workflow'}
    </Button>
  );
};

type FileActionsProps = Omit<ResetProps, 'onReset'> & { form: WorkflowForm };

// Importing or resetting fills the shown workflow, which Save then keeps; Export saves it as a
// file. A file brings only its stages to a workflow beside the default, which follows the
// default's rules.
const FileActions: FC<FileActionsProps> = ({ form, ...reset }) => {
  const { fill, at, disabled } = reset;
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

    if ('workflow' in read) fill(read.workflow, at);
  };

  return (
    // A pane of its own, like the workflows above and the stages below, which Ctrl+K reaches from
    // them.
    <div
      className="stage-workflow-file"
      data-setting-id="stages.file"
      data-vim-pane
      data-vim-controls
    >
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
          onPress={() => download(workflowFile(form.state.values, at))}
        >
          <FileDown size={16} aria-hidden="true" />
          Export workflow file
        </Button>
        <ResetWorkflow {...reset} onReset={() => setProblem(undefined)} />
      </div>
      {problem && <ErrorNotice>{problem}</ErrorNotice>}
    </div>
  );
};

type PipelineProps = {
  form: WorkflowForm;
  at: WorkflowSlot;
  setStages: SetStages;
  /** The stage picked in this workflow, kept above the tab panel, which the tabs mount again. */
  picked: string | undefined;
  onPick: (id: string) => void;
  disabled: boolean;
};

type StageFrameProps = ComponentProps<typeof StageList> & {
  setStages: SetStages;
  onFail: () => void;
};

// The canvas where there's room for six stages to a row, else the rail. Too narrow for the canvas,
// the rail is the same one whether React Flow has loaded or not, so a stage pressed while it loads
// isn't swapped out from under the pointer.
const StageFrame: FC<StageFrameProps> = ({ setStages, onFail, ...view }) => {
  const [width, frame] = useFrameWidth();

  return (
    <div ref={frame} className="stage-canvas-frame">
      {width < CANVAS_MIN_WIDTH ? (
        <StageList {...view} />
      ) : (
        <CatchBoundary getResetKey={() => 'canvas'} errorComponent={NoCanvas} onCatch={onFail}>
          <Suspense fallback={<StageCanvasSkeleton stages={view.stages} width={width} />}>
            <StageCanvas {...view} setStages={setStages} width={width} />
          </Suspense>
        </CatchBoundary>
      )}
    </div>
  );
};

/**
 * The shown workflow's stages and the picked one's form. Where there's room for six stages to a
 * row, they're drawn on a canvas with the form below; narrower, and while the canvas loads, they're
 * a rail beside or above the form. On a phone the form opens in a sheet over the rail.
 */
const Pipeline: FC<PipelineProps> = ({ form, at, setStages, picked, onPick, disabled }) => {
  const stages = useSelector(form.store, ({ values }) => stagesOf(values, at));
  const listError = useFieldError(form, stagesBase(at));
  const mobile = useIsMobile();
  const [sheet, setSheet] = useState(false);
  const [canvasFailed, setCanvasFailed] = useState(false);
  const wanted = picked ?? firstPicked(stages);
  // A stage that's gone, like after Import or Discard, gives way to the first.
  const found = stages.findIndex((stage) => stage.id === wanted);
  const index = Math.max(found, 0);
  const current = stages[index];

  const open = (id: string) => {
    onPick(id);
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
      at={at}
      index={index}
      disabled={disabled}
      onPick={open}
      inSheet={mobile}
    />
  );

  const view = {
    stages,
    picked: current?.id,
    onPick: open,
    onAdd: add,
    disabled,
    error: listError,
  };

  return (
    <div className="stage-pipeline">
      {mobile || canvasFailed ? (
        <StageList {...view} />
      ) : (
        <StageFrame {...view} setStages={setStages} onFail={() => setCanvasFailed(true)} />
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
      <p className="settings-section-description">These apply to every workflow.</p>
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

const saveStatus = (pending: boolean, changed: boolean) => {
  if (pending) return 'Saving…';

  return changed ? 'Unsaved changes' : 'Workflow saved.';
};

type WorkflowSaveOptions = {
  form: WorkflowForm;
  save: WorkflowFormState['save'];
  changed: boolean;
  disabled: boolean;
};

// The workflow's Save as its bar shows it, which a stage's instructions also save with.
const useWorkflowSave = ({ form, save, changed, disabled }: WorkflowSaveOptions) => {
  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const problem = useSelector(form.store, (state) => draftProblem(state, state.errors[0]));
  const shown = changed || pending || save.isSuccess;

  const editor: EditorSave = {
    run: () => submitDraft(form),
    label: pending ? 'Saving...' : 'Save workflow',
    canSave: canSubmit && !disabled,
    status: shown ? saveStatus(pending, changed) : undefined,
    error: changed ? problem : undefined,
  };

  return { pending, shown, editor };
};

type SaveBarProps = {
  workflow: ReturnType<typeof useWorkflowSave>;
  changed: boolean;
  onDiscard: () => void;
};

// The workflow saves on its own, so it has a bar of its own, kept in view like the page's one.
const WorkflowSaveBar: FC<SaveBarProps> = ({ workflow, changed, onDiscard }) => {
  const { pending, shown, editor } = workflow;

  if (!shown) return null;

  return (
    <div className="settings-save" role="region" aria-label="Save workflow" {...PINNED_BAR}>
      <span className="settings-save-status" role="status">
        {editor.status}
      </span>
      {editor.error && <ErrorNotice>{editor.error}</ErrorNotice>}
      <div className="settings-actions">
        <Button
          className="button button-quiet"
          isDisabled={!changed || pending}
          onPress={onDiscard}
        >
          Discard
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!editor.canSave}>
          {editor.label}
        </Button>
      </div>
    </div>
  );
};

type WorkflowsProps = Omit<ReturnType<typeof useWorkflowForm>, 'save' | 'changed' | 'pageDraft'> &
  Pick<SectionProps, 'snapshot'> & { disabled: boolean };

// The workflows as tabs over the shown one's file actions and stages.
const Workflows: FC<WorkflowsProps> = (props) => {
  const { form, fill, setStages, setWorkflows, snapshot, disabled } = props;
  const workflows = useSelector(form.store, ({ values }) => values.workflows);
  const [picked, setPicked] = useState(DEFAULT_WORKFLOW_ID);
  // The stage picked in each workflow, by the workflow's id.
  const [stagePicks, setStagePicks] = useState<Record<string, string>>({});
  // A workflow that's gone, like one Discard takes back, gives way to the default.
  const found = workflows.findIndex((workflow) => workflow.id === picked);
  const at = found === -1 ? undefined : found;
  const shown = at === undefined ? DEFAULT_WORKFLOW_ID : picked;
  const setShown: SetStages = (stages) => setStages(at, stages);

  return (
    <Tabs
      className="stage-workflow-panels"
      selectedKey={shown}
      onSelectionChange={(key) => setPicked(String(key))}
    >
      <fieldset className="settings-section" data-setting-id="stages.workflows">
        <legend>Workflow stages</legend>
        <p className="settings-section-description">
          The stages coding work runs through, in order. Pick a workflow to see its stages, and a
          stage to change it. Visor&apos;s own rules stay: agents never merge, deploy or push the
          default branch. Importing a workflow file fills in the form, and Save keeps it. Changes
          apply to work that hasn&apos;t finished its first stage yet; work past it keeps the stages
          it planned.
        </p>
        <WorkflowPicker
          form={form}
          setWorkflows={setWorkflows}
          at={at}
          onPick={setPicked}
          jiraWorkflows={snapshot.settings.jiraWorkflows}
          savedIds={namedWorkflows(snapshot.settings).map((workflow) => workflow.id)}
          disabled={disabled}
        />
        <FileActions form={form} fill={fill} at={at} id={shown} disabled={disabled} />
      </fieldset>
      <TabPanel key={shown} id={shown} className="stage-workflow-panel">
        <Pipeline
          form={form}
          at={at}
          setStages={setShown}
          picked={stagePicks[shown]}
          onPick={(id) => setStagePicks((picks) => ({ ...picks, [shown]: id }))}
          disabled={disabled}
        />
      </TabPanel>
    </Tabs>
  );
};

/**
 * The workflows' stages, what each tells the agent and enforces, and the pull request and Jira
 * rules they all follow.
 */
export const StageSettings: FC<SectionProps> = (props) => {
  const { save, changed, pageDraft, ...workflow } = useWorkflowForm(props);
  const { form, fill } = workflow;
  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const disabled = pending || pageDraft;
  const saving = useWorkflowSave({ form, save, changed, disabled });

  return (
    <Form className="settings-form" onSubmit={onDraftSubmit(form)}>
      <WorkflowSaveContext value={saving.editor}>
        <Workflows {...workflow} snapshot={props.snapshot} disabled={disabled} />
      </WorkflowSaveContext>
      <PullRequestsAndJira form={form} board={props.value.jiraBoard} disabled={disabled} />
      {pageDraft && (
        <p className="notice" role="status">
          Save or discard your other changes to edit the workflow.
        </p>
      )}
      <WorkflowSaveBar workflow={saving} changed={changed} onDiscard={() => fill()} />
    </Form>
  );
};
