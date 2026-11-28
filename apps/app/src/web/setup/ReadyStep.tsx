import { DEFAULT_APPEARANCE, resolveTheme } from '@visor/shared/appearance/themes';
import { Button } from '@visor/ui/controls';
import { CircleAlert, CircleCheck } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { ownerInitials, useOwnerName, useOwnerPhoto } from '~/web/profile/api';
import { useModelLogins } from '~/web/settings/model-logins/api';
import { useAppearance } from '~/web/themes/apply';

import { useSkillChecks, useToolChecks } from './api';
import { implicitModel } from './providers';
import type { StepId, StepProps } from './steps';
import { neededTools } from './tools';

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

const ToolsSummary: FC<Pick<StepProps, 'onEdit'>> = ({ onEdit }) => {
  const tools = useToolChecks().data;

  if (!tools) return null;

  const needed = neededTools(tools);

  return (
    <SummaryRow step="tools" label="Tools" ready={needed.ready === needed.total} onEdit={onEdit}>
      {count(needed.ready, needed.total, 'ready')}
    </SummaryRow>
  );
};

const SkillsSummary: FC<Pick<StepProps, 'onEdit'>> = ({ onEdit }) => {
  const skills = useSkillChecks().data?.skills;

  if (!skills?.length) return null;

  const installed = skills.filter((skill) => skill.installed).length;

  return (
    <SummaryRow step="skills" label="Skills" ready={installed === skills.length} onEdit={onEdit}>
      {count(installed, skills.length, 'installed')}
    </SummaryRow>
  );
};

export const ReadyStep: FC<StepProps> = ({ value, onEdit }) => {
  const name = useOwnerName();
  const photo = useOwnerPhoto().data;
  const logins = useModelLogins().data;
  const chosen = { ...value, ...implicitModel(value, logins) };
  const theme = resolveTheme(useAppearance() ?? DEFAULT_APPEARANCE);

  const model = logins?.models.find(
    (item) => item.provider === chosen.provider && item.id === chosen.model,
  );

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
        <ToolsSummary onEdit={onEdit} />
        <ProjectsSummary onEdit={onEdit} />
        <JiraSummary value={value} onEdit={onEdit} />
        <SkillsSummary onEdit={onEdit} />
      </ul>
      <p className="setup-footnote">
        Settings has the rest when you want it: workflow stages, which models the picker offers,
        calendars, linked instances, notifications and keyboard shortcuts.
      </p>
      <p className="setup-footnote">
        New tasks start in Manual, pausing after each stage, and each task has its own Auto switch.
        Settings has the default, and whether Visor starts when you log in.
      </p>
      <p className="setup-footnote">Once you're in, start a Jira ticket, a todo or a chat.</p>
    </>
  );
};
