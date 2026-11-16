import type { SettingsGroupProps } from '@/web/settings/draft';

export type StepId =
  | 'you'
  | 'appearance'
  | 'models'
  | 'tools'
  | 'projects'
  | 'jira'
  | 'github'
  | 'skills'
  | 'work'
  | 'done';

export type StepProps = SettingsGroupProps & {
  onEdit: (step: StepId) => void;
};
