export type SetupStepId =
  'you' | 'appearance' | 'models' | 'tools' | 'projects' | 'jira' | 'skills' | 'done';

export type SetupStep = {
  id: SetupStepId;
  title: string;
  hint: string;
  heading: string;
  lead: string;
  skip?: string;
};

export const SETUP_STEPS: readonly SetupStep[] = [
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
    lead: 'Visor uses your own command-line tools and their sign-ins, and keeps no GitHub credentials of its own.',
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
    lead: 'Sign in with an API token, then pick the board Visor follows and the projects its tickets work in. You can skip this and set it up in Settings later.',
    skip: 'Skip Jira',
  },
  {
    id: 'skills',
    title: 'Skills',
    hint: 'Agent skills',
    heading: 'Install skills',
    lead: "The default workflow uses these when it opens a pull request and gets it to pass. They go into your own skills folder, and you can leave out any you don't want.",
    skip: 'Skip skills',
  },
  {
    id: 'done',
    title: 'Ready',
    hint: 'Review and start',
    heading: "You're all set",
    lead: 'Here is what Visor starts with. All of it lives in Settings if you want to change it later.',
  },
];

export const ONWARD_COPY = {
  next: 'Continue',
  withoutModel: 'Continue without a model',
  installSkills: 'Install {count} and continue',
} as const;

export const skillsOnward = (count: number) =>
  count ? ONWARD_COPY.installSkills.replace('{count}', String(count)) : ONWARD_COPY.next;
