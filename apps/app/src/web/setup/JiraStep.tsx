import { linkedProjectKeys } from '@visor/shared/jira-panel';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Loading } from '@visor/ui/ui';
import { Check, CircleAlert, CircleCheck, RefreshCw } from 'lucide-react';
import type { FC } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';

import { WorkflowMapping } from '~/web/jira/WorkflowMapping';
import { JiraKeyProjects } from '~/web/settings/JiraKeyProjects';
import '~/web/settings/assets/jira-settings.css';

import { useRefreshBackend } from './api';
import { JIRA_PARTS, type JiraSetup } from './jira-setup';
import { JiraReady } from './JiraReady';
import type { StepProps } from './steps';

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

// Check again reads the login shell first, so a JIRA_API_TOKEN added since Visor started counts.
const Connect: FC<{ jira: JiraSetup }> = ({ jira }) => {
  const data = jira.connection.data;
  const refresh = useRefreshBackend();

  if (jira.connection.isPending) return <Loading label="Checking Jira" rows={2} />;

  return (
    <ul className="setup-rows">
      <li className="setup-row" data-tone={data?.connected ? 'ready' : 'signed-out'}>
        {data?.connected ? (
          <CircleCheck size={20} aria-hidden="true" />
        ) : (
          <CircleAlert size={20} aria-hidden="true" />
        )}
        <div className="setup-row-text">
          <strong>{data?.connected ? 'Connected to Jira' : 'Jira is not connected'}</strong>
          <span className="setup-muted">
            {data?.connected
              ? [data.site && new URL(data.site).host, data.account?.name]
                  .filter(Boolean)
                  .join(' · ')
              : 'Sign in with the jira CLI and set JIRA_API_TOKEN, then check again. Continue skips Jira for now.'}
          </span>
        </div>
        <Button
          className="button button-quiet"
          isDisabled={jira.connection.isFetching || refresh.isPending}
          onPress={() => refresh.mutate()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          Check again
        </Button>
      </li>
    </ul>
  );
};

const PickBoard: FC<{ jira: JiraSetup }> = ({ jira }) => {
  if (jira.boards.isPending) return <Loading label="Reading boards" rows={4} />;

  if (jira.boards.error) return <ErrorNotice>{errorText(jira.boards.error)}</ErrorNotice>;

  if (!jira.boards.data?.boards.length)
    return (
      <p className="setup-muted" role="status">
        Jira has no boards you can see. Skip Jira for now, or make a board in Jira and come back
        from Settings, Jira.
      </p>
    );

  return (
    <RadioGroup
      className="setup-jira-boards"
      value={jira.chosen === undefined ? null : String(jira.chosen)}
      onChange={(id) => jira.choose(Number(id))}
      isDisabled={jira.busy}
    >
      <Label className="setup-muted">
        Visor follows one board's columns. Switch any time from the Jira view.
      </Label>
      {jira.boards.data?.boards.map((board) => (
        <Radio key={board.id} value={String(board.id)} className="setup-jira-board">
          <span className="setup-jira-radio" aria-hidden="true" />
          {board.name}
          <span className="setup-muted">
            {[board.project?.key, board.type].filter(Boolean).join(' · ')}
          </span>
        </Radio>
      ))}
    </RadioGroup>
  );
};

// Its own notes cover a key with no projects, so nothing here blocks Continue.
const KeyProjects: FC<StepProps> = ({ value, onChange, disabled }) => (
  <div className="setup-jira-mapping">
    <p className="setup-muted">
      Choose the projects each key's tickets work in. A ticket starts in its key's first project,
      and with more than one, its agent picks the one the work belongs in.
    </p>
    <JiraKeyProjects
      value={value}
      onChange={onChange}
      disabled={disabled}
      keys={linkedProjectKeys([value.jiraBoard, ...(value.jiraBoards ?? [])])}
    />
  </div>
);

/**
 * Setup's optional Jira step: connect, pick a board, review the guessed mapping, link the projects
 * its tickets work in, done.
 */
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
            Visor put each Jira status in the stage its name and category suggest. Move any that
            landed in the wrong stage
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
