import type { AdfNode } from '~/server/jira/adf';

import { hoursAgo } from '../clock';
import { demoStatus } from '../jira-boards';
import {
  LARGE_TICKET_COMMENTS,
  LARGE_TICKET_DESCRIPTION,
  LARGE_TICKET_KEY,
} from '../jira-large-ticket';

export const DEMO_JIRA_SITE = 'https://jira.aperture.example';

export const PEOPLE = {
  chell: { name: 'Chell Johnson', color: '#4ec9b0' },
  cave: { name: 'Cave Lindqvist', color: '#569cd6' },
  caroline: { name: 'Caroline Hayes', color: '#ddb5f2' },
  doug: { name: 'Doug Rattmann', color: '#dcdcaa' },
  greg: { name: 'Greg Wheatley', color: '#ff8e87' },
  rick: { name: 'Rick Adventure', color: '#ce9178' },
} as const;

export type Person = keyof typeof PEOPLE;

export const user = (id: Person) => ({
  accountId: `demo-${id}`,
  displayName: PEOPLE[id].name,
  emailAddress: `${id}@aperture.example`,
  avatarUrls: { '48x48': `${DEMO_JIRA_SITE}/avatars/${id}.png` },
});

export type DemoCard = [key: string, summary: string, status: string, assignee?: Person];

const doc = (text: string): AdfNode & { version?: number } => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

export const issue = (key: string, summary: string, status: string, assignee?: Person) => ({
  key,
  fields: {
    summary,
    status: demoStatus(status),
    issuetype: { name: 'Story' },
    priority: { name: 'Medium' },
    assignee: assignee ? user(assignee) : null,
    reporter: user('caroline'),
    updated: hoursAgo(Number(key.split('-')[1]) % 30),
    labels: ['web'],
    description: doc(`${summary}. Acceptance: covered by tests and checked on a phone.`),
    subtasks: [],
    comment: {
      comments: [
        {
          id: '1',
          author: user('rick'),
          body: doc('Designs are linked in the epic.'),
          created: hoursAgo(20),
        },
      ],
    },
  },
});

export const PARENTS = new Map<string, string>();

const subtask = (parent: string, ...[key, summary, status, assignee]: Parameters<typeof issue>) => {
  const item = issue(key, summary, status, assignee);

  PARENTS.set(key, parent);

  return { ...item, fields: { ...item.fields, issuetype: { name: 'Sub-task', subtask: true } } };
};

// oxlint-disable-next-line visor/comments -- the bench opens it by its key
// Not on any board, so the board and its tests stay as they are; the bench opens it by its key.
const largeTicket = () => {
  const item = issue(
    LARGE_TICKET_KEY,
    'Keep the evening chamber schedule on time',
    'In Progress',
    'cave',
  );

  return {
    ...item,
    fields: {
      ...item.fields,
      description: LARGE_TICKET_DESCRIPTION,
      comment: {
        comments: LARGE_TICKET_COMMENTS.map(({ id, author, hours, body }) => ({
          id,
          author: user(author),
          body,
          created: hoursAgo(hours),
        })),
      },
    },
  };
};

const EXPORT_SUBTASKS = [
  subtask('TEST-450', 'TEST-451', 'Agree the spreadsheet columns', 'Done', 'caroline'),
  subtask('TEST-450', 'TEST-452', 'Write the spreadsheet writer', 'Ready for QA', 'cave'),
  subtask('TEST-450', 'TEST-453', 'Stream rows instead of loading them all', 'In Progress', 'doug'),
  subtask('TEST-450', 'TEST-454', 'Add the export button to the results page', 'To Do', 'greg'),
  subtask('TEST-450', 'TEST-455', 'Note the export in the release notes', 'Ready to Release'),
];

export const ISSUES = [
  issue('TEST-412', 'Show saved carts on the account page', 'Code Review', 'chell'),
  issue('TEST-415', 'Companion cube shows the wrong price at checkout', 'In Progress', 'chell'),
  issue('TEST-417', 'Move checkout copy into the CMS', 'In Progress', 'cave'),
  issue('TEST-419', 'Speed up the test subject dashboard query', 'In QA', 'doug'),
  issue('TEST-421', 'Send a welcome email after onboarding', 'To Do'),
  issue('TEST-424', 'Export order history as CSV', 'Ready to Release', 'cave'),
  issue('TEST-426', 'Cake countdown on the rewards page is off by one', 'To Do', 'chell'),
  issue('TEST-436', 'Make the chamber board readable on phones', 'In Progress', 'chell'),
  issue('TEST-423', 'Remove the legacy checkout feature flag', 'QA Passed', 'doug'),
  issue('GEL-77', 'Keep the cart when the app goes offline', 'Selected for Development', 'cave'),
  issue('GEL-81', 'Show order status in a push notification', 'In Review', 'caroline'),
  issue('GEL-84', 'Support dark mode on the receipt screen', 'Backlog'),
  issue('CORE-31', 'Rotate the payments service certificates', 'Blocked', 'doug'),
  issue('TEST-440', 'Let test subjects pick their own chamber music', 'Solutioning'),
  issue('TEST-442', 'Archive chamber results older than a year', 'Solutioning', 'rick'),
  issue('TEST-445', 'Translate the safety briefing into Portuguese', 'Solutioning'),
  issue('TEST-450', 'Export chamber results as a spreadsheet', 'Code Review', 'cave'),
  issue('TEST-428', 'Fix the login redirect loop', 'Triage', 'chell'),
  issue('TEST-429', 'Show how many chambers are ready', 'In Review', 'chell'),
  issue('TEST-431', 'Add a greeting banner to the home page', 'Blocked', 'chell'),
  issue('TEST-433', 'Check the sign-in page copy', 'Blocked', 'chell'),
  ...EXPORT_SUBTASKS,
  largeTicket(),
];

export type DemoIssue = (typeof ISSUES)[number];

export type DemoIssues = DemoIssue[];
