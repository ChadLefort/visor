import type { SettingsGroupProps } from '../settings/draft';

export type StepId =
  'you' | 'appearance' | 'models' | 'tools' | 'projects' | 'jira' | 'skills' | 'done';

export type StepProps = SettingsGroupProps & {
  onEdit: (step: StepId) => void;
};

type Step = {
  id: StepId;
  title: string;
  hint: string;
  heading: string;
  lead: string;
  skip?: string;
};

export const STEPS: readonly Step[] = [
  {
    id: 'you',
    title: 'You',
    hint: 'Name and photo',
    heading: 'Welcome to Visor',
    lead: 'A few minutes of setup and Visor is ready to work on your tickets. First, how you show up in conversations.',
  },
  {
    id: 'appearance',
    title: 'Appearance',
    hint: 'Theme and window',
    heading: 'Make it yours',
    lead: 'Pick a theme. Everything you change applies right away, and it all lives in Settings later.',
  },
  {
    id: 'models',
    title: 'Models',
    hint: 'Sign in to a model',
    heading: 'Connect a model',
    lead: 'Visor needs a model to work. Sign in with a subscription you already have, then pick what new tasks start on.',
  },
  {
    id: 'tools',
    title: 'Tools',
    hint: 'CLIs and Copilot',
    heading: 'Check your tools',
    lead: 'Visor uses your own command-line tools and their sign-ins, and keeps no GitHub or Jira credentials of its own.',
  },
  {
    id: 'projects',
    title: 'Projects',
    hint: 'Your repositories',
    heading: 'Where you work',
    lead: 'Add the repositories you work in. Each task gets its own worktree beside its project, so your checkouts stay as they are.',
  },
  {
    id: 'jira',
    title: 'Jira',
    hint: 'Optional',
    heading: 'Connect Jira',
    lead: 'Pick the Jira board Visor follows and the projects its tickets work in. You can skip this and set it up in Settings later.',
    skip: 'Skip Jira',
  },
  {
    id: 'skills',
    title: 'Skills',
    hint: 'Agent skills',
    heading: 'Install skills',
    lead: "Visor's stages follow these skills. They go in your skills directory, where you and other agents can use them.",
  },
  {
    id: 'done',
    title: 'Ready',
    hint: 'Review and start',
    heading: "You're all set",
    lead: 'Here is what Visor starts with. All of it lives in Settings if you want to change it later.',
  },
];
