import { linkedProjectKeys } from '@visor/shared/jira/jira-panel';
import { JIRA_SETUP_COPY } from '@visor/shared/jira/jira-setup';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Loading } from '@visor/ui/feedback/ui';
import { Check, CircleCheck } from 'lucide-react';
import type { FC } from 'react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';

import { JiraLogin } from '~/web/jira/JiraLogin';
import { WorkflowMapping } from '~/web/jira/WorkflowMapping';
import { JiraKeyProjects } from '~/web/settings/JiraKeyProjects';
import '~/web/settings/assets/jira-settings.css';

import { JIRA_PARTS } from './jira-setup';
import type { JiraSetup } from './jira-setup';
import { JiraReady } from './JiraReady';
import type { StepProps } from './step-props';

type JiraStepProps = StepProps & { jira: JiraSetup };

const Parts: FC<{ part: number }> = ({ part }) => (
  <ol className="setup-jira-parts" aria-label="Jira setup">
    {JIRA_PARTS.map((name, index) => (
      <li
        key={name}
        aria-current={index === part ? 'step' : undefined}
        data-done={index < part || undefined}
      >
        <span aria-hidden="true">
          {index < part ? <Check size={12} strokeWidth={3} /> : index + 1}
        </span>
        {name}
      </li>
    ))}
  </ol>
);

const Connect: FC<{ jira: JiraSetup }> = ({ jira }) => {
  const { data, error } = jira.connection;

  if (error) return <ErrorNotice>{errorText(error)}</ErrorNotice>;

  if (!data) return <Loading label="Checking Jira" rows={2} />;

  return (
    <div className="setup-jira-connect">
      {data.connected && (
        <div className="setup-row" data-tone="ready">
          <CircleCheck size={20} aria-hidden="true" />
          <div className="setup-row-text">
            <strong>Connected to Jira</strong>
            <span className="setup-muted">
              {[data.site && new URL(data.site).host, data.account?.name]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>
      )}
      <JiraLogin connection={data} />
    </div>
  );
};

const PickBoard: FC<{ jira: JiraSetup }> = ({ jira }) => {
  if (jira.boards.isPending) return <Loading label="Reading boards" rows={4} />;

  if (jira.boards.error) return <ErrorNotice>{errorText(jira.boards.error)}</ErrorNotice>;

  if (!jira.boards.data?.boards.length) {
    return (
      <p className="setup-muted" role="status">
        {JIRA_SETUP_COPY.noBoards}
      </p>
    );
  }

  return (
    <RadioGroup
      className="setup-jira-boards"
      value={jira.chosen === undefined ? null : String(jira.chosen)}
      onChange={(id) => jira.choose(Number(id))}
      isDisabled={jira.busy}
    >
      <Label className="setup-muted">{JIRA_SETUP_COPY.board}</Label>
      {jira.boards.data?.boards.map((board) => (
        <RadioField key={board.id} value={String(board.id)}>
          <RadioButton className="setup-jira-board">
            <span className="setup-jira-radio" aria-hidden="true" />
            {board.name}
            <span className="setup-muted">
              {[board.project?.key, board.type].filter(Boolean).join(' · ')}
            </span>
          </RadioButton>
        </RadioField>
      ))}
    </RadioGroup>
  );
};

const KeyProjects: FC<StepProps> = ({ value, onChange, disabled }) => (
  <div className="setup-jira-mapping">
    <p className="setup-muted">{JIRA_SETUP_COPY.projects}</p>
    <JiraKeyProjects
      value={value}
      onChange={onChange}
      disabled={disabled}
      keys={linkedProjectKeys([value.jiraBoard, ...(value.jiraBoards ?? [])])}
    />
  </div>
);

export const JiraStep: FC<JiraStepProps> = (props) => {
  const { jira, value, onChange, disabled } = props;

  return (
    <>
      <Parts part={jira.part} />
      {jira.part === 0 && <Connect jira={jira} />}
      {jira.part === 1 && <PickBoard jira={jira} />}
      {jira.part === 2 && (
        <div className="setup-jira-mapping">
          <p className="setup-muted">
            {JIRA_SETUP_COPY.mapping} Move any that landed in the wrong stage
            {jira.unsure?.length ? ', starting with the ones marked not sure' : ''}. You can change
            this later in Settings, Jira.
          </p>
          <WorkflowMapping
            board={value.jiraBoard}
            unsure={jira.unsure}
            disabled={disabled}
            onChange={(jiraBoard) => onChange({ jiraBoard })}
          />
        </div>
      )}
      {jira.part === 3 && <KeyProjects {...props} />}
      {jira.part === 4 && <JiraReady {...props} />}
    </>
  );
};
