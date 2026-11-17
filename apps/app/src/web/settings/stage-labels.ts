/**
 * A stage's parts as its form labels them. Settings search and a workflow's problems name them the
 * same way, so this stays free of imports for the search, which every page loads.
 */
export const STAGE_LABELS = {
  instructions: 'What the agent is told',
  commands: 'Commands that check the work',
  rules: 'What Visor enforces here',
  enabled: 'Run this stage',
  readOnly: 'Read-only',
  skippable: 'The first stage can leave it out',
  requiresPullRequest: 'Needs a pull request to finish',
  movesJira: 'Jira tickets can move here',
  returnsTo: 'Can go back to',
  kind: 'What this stage does',
  handsBackAfter: 'A run hands back after',
} as const;
