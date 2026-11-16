import { DEFAULT_APPEARANCE, resolveTheme } from '@visor/shared/appearance/themes';
import { Button } from '@visor/ui/controls';
import { CircleAlert, CircleCheck } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { useDashboardPart } from '@/web/data/dashboard';
import { ownerInitials, useOwnerName, useOwnerPhoto } from '@/web/profile/api';
import { useBackground } from '@/web/settings/background';
import { GITHUB_CHOICES } from '@/web/settings/github-choices';
import { useModelLogins } from '@/web/settings/model-logins/api';
import { useAppearance } from '@/web/themes/apply';

import { useSkillChecks, useToolChecks } from './api';
import { implicitModel } from './providers';
import type { StepId, StepProps } from './steps';
import { ghReady, neededTools } from './tools';

type SummaryRowProps = {
  step: StepId;
  label: string;
  ready: boolean;
  onEdit: StepProps['onEdit'];
  children: ReactNode;
};

const SummaryRow: FC<SummaryRowProps> = ({ step, label, ready, onEdit, children }) => (
  <li className="setup-summary-row" data-ready={ready || undefined}>
    {ready ? (
      <CircleCheck size={18} aria-label="Ready" />
    ) : (
      <CircleAlert size={18} aria-label="Needs attention" />
    )}
    <span className="setup-summary-label">{label}</span>
    <span className="setup-summary-value">{children}</span>
    <Button className="text-button" aria-label={`Edit ${label}`} onPress={() => onEdit(step)}>
      Edit
    </Button>
  </li>
);

// Jira is optional, so a skipped step is as ready as a picked board.
const JiraSummary: FC<Pick<StepProps, 'value' | 'onEdit'>> = ({ value, onEdit }) => (
  <SummaryRow step="jira" label="Jira" ready onEdit={onEdit}>
    {value.jiraBoard.id === undefined
      ? 'Skipped'
      : `${value.jiraBoard.name}${value.jiraEnabled ? ', starts tickets automatically' : ''}`}
  </SummaryRow>
);

// GitHub is optional too, so without gh it's skipped rather than wrong.
const GithubSummary: FC<Pick<StepProps, 'value' | 'onEdit'>> = ({ value, onEdit }) => {
  const tools = useToolChecks().data;
  const chosen = value.githubRepositories ?? 'all';

  return (
    <SummaryRow step="github" label="GitHub" ready onEdit={onEdit}>
      {tools && ghReady(tools) ? GITHUB_CHOICES.find(([id]) => id === chosen)?.[1] : 'Skipped'}
    </SummaryRow>
  );
};

const ProjectsSummary: FC<Pick<StepProps, 'onEdit'>> = ({ onEdit }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects ?? []).data ?? [];

  return (
    <SummaryRow step="projects" label="Projects" ready={projects.length > 0} onEdit={onEdit}>
      {projects.length
        ? projects.map((project) => project.name).join(', ')
        : 'None yet; add one any time'}
    </SummaryRow>
  );
};

const count = (done: number, total: number, noun: string) => `${done} of ${total} ${noun}`;

export const ReadyStep: FC<StepProps> = ({ value, onEdit }) => {
  const restart = useDesktopRestart();
  // As in Settings, only this computer's page in the desktop app offers starting at login.
  const thisComputer = Boolean(restart);
  const background = useBackground().data;
  const name = useOwnerName();
  const photo = useOwnerPhoto().data;
  const logins = useModelLogins().data;
  const tools = useToolChecks().data;
  const skills = useSkillChecks().data;
  const chosen = { ...value, ...implicitModel(value, logins) };
  const theme = resolveTheme(useAppearance() ?? DEFAULT_APPEARANCE);

  const model = logins?.models.find(
    (item) => item.provider === chosen.provider && item.id === chosen.model,
  );

  const needed = tools && neededTools(tools);
  const skillsInstalled = skills?.skills.filter((skill) => skill.installed).length;

  return (
    <>
      <ul className="setup-summary">
        <SummaryRow step="you" label="You" ready={Boolean(name)} onEdit={onEdit}>
          <span className="setup-avatar setup-avatar-small" aria-hidden="true">
            {photo ? <img src={photo} alt="" width={28} height={28} /> : ownerInitials(name)}
          </span>
          {name}
        </SummaryRow>
        <SummaryRow step="appearance" label="Theme" ready onEdit={onEdit}>
          {theme.name}
        </SummaryRow>
        <SummaryRow step="models" label="Model" ready={Boolean(chosen.model)} onEdit={onEdit}>
          {model?.name ?? chosen.model ?? 'Not signed in yet'}
        </SummaryRow>
        {needed && (
          <SummaryRow
            step="tools"
            label="Tools"
            ready={needed.ready === needed.total}
            onEdit={onEdit}
          >
            {count(needed.ready, needed.total, 'ready')}
          </SummaryRow>
        )}
        <ProjectsSummary onEdit={onEdit} />
        <JiraSummary value={value} onEdit={onEdit} />
        <GithubSummary value={value} onEdit={onEdit} />
        {skills && skills.skills.length > 0 && skillsInstalled !== undefined && (
          <SummaryRow
            step="skills"
            label="Skills"
            ready={skillsInstalled === skills.skills.length}
            onEdit={onEdit}
          >
            {count(skillsInstalled, skills.skills.length, 'installed')}
          </SummaryRow>
        )}
        {thisComputer && background?.available && (
          <SummaryRow step="work" label="At login" ready onEdit={onEdit}>
            {`Visor starts when you ${background.enabled ? 'log in' : 'open the app'}`}
          </SummaryRow>
        )}
        <SummaryRow step="work" label="Mode" ready onEdit={onEdit}>
          {value.workflowDefaultMode === 'auto'
            ? 'Auto, continuing until a blocker'
            : 'Manual, pausing after each stage'}
        </SummaryRow>
      </ul>
      <p className="setup-footnote">
        Settings has the rest when you want it: workflow stages, which models the picker offers,
        calendars, linked instances, notifications and keyboard shortcuts.
      </p>
      <p className="setup-footnote">
        {restart
          ? 'Visor restarts its backend when you start, to pick up your sign-ins.'
          : "Restart Visor's backend once you start, so it picks up your sign-ins."}{' '}
        Then open a Jira ticket or a local task from the Board, or start a chat.
      </p>
    </>
  );
};
