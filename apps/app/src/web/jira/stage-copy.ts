import type { JiraMapping } from '@visor/shared/jira/jira-panel';

type StageCopy = {
  name: string;
  meaning: string;
  /** A board can do without it, so an empty one reads as not used. */
  optional?: boolean;
};

export const STAGE_COPY: Record<JiraMapping, StageCopy> = {
  new: { name: 'To do', meaning: 'Not started yet' },
  building: { name: 'Building', meaning: 'The agent starts work here' },
  review: { name: 'In review', meaning: 'PR open. You move it on.' },
  testing: { name: 'Testing', meaning: 'QA is checking it' },
  approved: { name: 'QA passed', meaning: 'QA signed off. You merge.' },
  merged: { name: 'Merged', meaning: 'Waiting to deploy' },
  done: { name: 'Done', meaning: 'Finished', optional: true },
  stopped: { name: 'Stopped', meaning: "Won't be done", optional: true },
  ignore: { name: 'Ignored', meaning: 'Hidden from Visor' },
};
