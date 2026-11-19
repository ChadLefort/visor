import { useSelector } from '@tanstack/react-form';
import { DEFAULT_WORKFLOW_ID, DEFAULT_WORKFLOW_NAME } from '@visor/shared/workflow-config';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input, SegmentIndicator } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { type FC, useState } from 'react';
import { DialogTrigger, FieldError, Label, Tab, TabList, TextField } from 'react-aria-components';

import {
  addWorkflow,
  duplicateWorkflow,
  type NamedWorkflowDraft,
  renameProblem,
  workflowFieldError,
  type WorkflowSlot,
} from './workflow-draft';
import type { WorkflowForm, WorkflowFormState } from './workflow-form';

const KEYS = new Intl.ListFormat('en', { type: 'conjunction' });

type RenameFieldProps = {
  workflows: readonly NamedWorkflowDraft[];
  at: number;
  onRename: (name: string) => void;
  onCancel: () => void;
};

// The new name, which a name another workflow has, or none, can't take.
const RenameField: FC<RenameFieldProps> = ({ workflows, at, onRename, onCancel }) => {
  const [name, setName] = useState(workflows[at]?.name ?? '');
  const [problem, setProblem] = useState<string>();

  const rename = () => {
    const next = name.trim();
    const refused = renameProblem(workflows, at, next);

    if (refused) {
      setProblem(refused);

      return;
    }

    onRename(next);
  };

  return (
    <>
      <TextField
        className="field"
        value={name}
        onChange={(next) => {
          setName(next);
          setProblem(undefined);
        }}
        isInvalid={Boolean(problem)}
        autoFocus
      >
        <Label>Workflow name</Label>
        <Input
          spellCheck={false}
          autoComplete="off"
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;

            // The popover sits outside the page's form in the page, but not for React.
            event.preventDefault();
            rename();
          }}
        />
        <FieldError>{problem}</FieldError>
      </TextField>
      <div className="settings-actions">
        <Button className="button button-quiet" onPress={onCancel}>
          Cancel
        </Button>
        <Button className="button button-primary" onPress={rename}>
          Rename
        </Button>
      </div>
    </>
  );
};

type RenameProps = Omit<RenameFieldProps, 'onCancel'> & { name: string; disabled: boolean };

// Renaming keeps the workflow's id, which work, projects and Jira keys know it by.
const RenameWorkflow: FC<RenameProps> = ({ name, disabled, onRename, ...field }) => {
  const [open, setOpen] = useState(false);

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button className="button button-quiet" aria-label={`Rename ${name}`} isDisabled={disabled}>
        <Pencil size={16} aria-hidden="true" />
        Rename
      </Button>
      <ResponsivePopover
        title={`Rename ${name}`}
        className="popover"
        dialogClassName="stage-workflow-rename"
        placement="bottom start"
      >
        <RenameField
          {...field}
          onRename={(next) => {
            onRename(next);
            setOpen(false);
          }}
          onCancel={() => setOpen(false)}
        />
      </ResponsivePopover>
    </DialogTrigger>
  );
};

type RemoveProps = {
  name: string;
  /** The Jira keys whose tickets follow it, as saved. */
  keys: string[];
  disabled: boolean;
  onRemove: () => void;
};

// Removing asks first, and says which Jira keys go back to the default with it.
const RemoveWorkflow: FC<RemoveProps> = ({ name, keys, disabled, onRemove }) => {
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Button
        className="button button-quiet"
        aria-label={`Remove ${name}`}
        isDisabled={disabled}
        onPress={() => setAsking(true)}
      >
        <Trash2 size={16} aria-hidden="true" />
        Remove
      </Button>
      <ConfirmDialog
        isOpen={asking}
        onOpenChange={setAsking}
        title={`Remove ${name}?`}
        confirmLabel="Remove"
        pendingLabel="Removing..."
        pending={false}
        onConfirm={() => {
          setAsking(false);
          onRemove();
        }}
      >
        <p>
          It goes once you save the workflow. Projects and work that follow it follow{' '}
          {DEFAULT_WORKFLOW_NAME} instead.
        </p>
        {keys.length > 0 && (
          <p>
            {KEYS.format(keys)} tickets will follow {DEFAULT_WORKFLOW_NAME} too.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
};

type WorkflowPickerProps = Pick<WorkflowFormState, 'setWorkflows'> & {
  form: WorkflowForm;
  /** The shown workflow: the default, or the one at this place beside it. */
  at: WorkflowSlot;
  onPick: (id: string) => void;
  /** Which workflow each Jira project key's tickets follow, as saved. */
  jiraWorkflows: Record<string, string> | undefined;
  /** The saved workflows' ids, which a new one never takes. */
  savedIds: readonly string[];
  disabled: boolean;
};

// New workflow and Duplicate, and Rename and Remove for any but the default.
const WorkflowActions: FC<WorkflowPickerProps> = (props) => {
  const { form, setWorkflows, at, onPick, jiraWorkflows, savedIds, disabled } = props;
  const workflows = useSelector(form.store, ({ values }) => values.workflows);
  const shown = at === undefined ? undefined : workflows[at];
  const name = shown?.name ?? DEFAULT_WORKFLOW_NAME;

  const keys = Object.entries(jiraWorkflows ?? {}).flatMap(([key, id]) =>
    shown && id === shown.id ? [key] : [],
  );

  const place = (placed: { workflows: NamedWorkflowDraft[]; id: string }) => {
    setWorkflows(placed.workflows);
    onPick(placed.id);
  };

  return (
    <div className="stage-workflow-actions" role="group" aria-label="Workflow actions">
      <Button
        className="button button-quiet"
        isDisabled={disabled}
        onPress={() => place(addWorkflow(form.state.values, savedIds))}
      >
        <Plus size={16} aria-hidden="true" />
        New workflow
      </Button>
      {at !== undefined && (
        <RenameWorkflow
          name={name}
          workflows={workflows}
          at={at}
          disabled={disabled}
          onRename={(next) =>
            setWorkflows(
              workflows.map((each, index) => (index === at ? { ...each, name: next } : each)),
            )
          }
        />
      )}
      <Button
        className="button button-quiet"
        aria-label={`Duplicate ${name}`}
        isDisabled={disabled}
        onPress={() => place(duplicateWorkflow(form.state.values, at, savedIds))}
      >
        <Copy size={16} aria-hidden="true" />
        Duplicate
      </Button>
      {at !== undefined && (
        <RemoveWorkflow
          name={name}
          keys={keys}
          disabled={disabled}
          onRemove={() => {
            setWorkflows(workflows.toSpliced(at, 1));
            onPick(DEFAULT_WORKFLOW_ID);
          }}
        />
      )}
    </div>
  );
};

/**
 * Every workflow, the default first, as tabs that show one's stages below, with the buttons that
 * add, rename, copy and remove them. These change the form, which Save workflow keeps with the
 * rest.
 */
export const WorkflowPicker: FC<WorkflowPickerProps> = (props) => {
  const { form, at } = props;
  const workflows = useSelector(form.store, ({ values }) => values.workflows);

  // Too many workflows or all of them too long, else a name the shown one can't have.
  const problem = useSelector(
    form.store,
    ({ values }) =>
      workflowFieldError(values, 'workflows') ??
      (at === undefined ? undefined : workflowFieldError(values, `workflows[${at}].name`)),
  );

  return (
    // A pane of its own above the file actions. On the tabs, H and L, h and l or the arrow keys
    // pick a workflow; on the buttons beside them, h and l step from one to the next.
    <div className="stage-workflows" data-vim-pane data-vim-controls>
      <TabList className="segmented stage-workflow-tabs" aria-label="Workflows">
        <Tab id={DEFAULT_WORKFLOW_ID} className="segment">
          <SegmentIndicator />
          {DEFAULT_WORKFLOW_NAME}
        </Tab>
        {workflows.map((workflow) => (
          <Tab key={workflow.id} id={workflow.id} className="segment">
            <SegmentIndicator />
            {workflow.name}
          </Tab>
        ))}
      </TabList>
      <WorkflowActions {...props} />
      {problem && <ErrorNotice>{problem}</ErrorNotice>}
    </div>
  );
};
