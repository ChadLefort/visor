import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';

import type { JiraView } from './board-reads';
import type { NewJiraIssue } from './panel';

export type JiraChange =
  | { kind: 'move'; key: string; to: string }
  | { kind: 'comment'; key: string; body: string }
  | { kind: 'assign'; key: string; to: string | null }
  | { kind: 'rename'; key: string; summary: string }
  | { kind: 'describe'; key: string; body: string }
  | ({ kind: 'create' } & NewJiraIssue);

const KEY = JIRA_KEY.source.slice(1, -1);
const PROJECT = '[A-Z][A-Z0-9]*';

const line = (pattern: string) => new RegExp(`^${pattern}$`);
const text = (pattern: string) => new RegExp(`^${pattern}$`, 's');

const FORMS: { form: string; pattern: RegExp; read: (parts: string[]) => JiraChange }[] = [
  {
    form: 'Move KEY to STATUS',
    pattern: line(`Move (${KEY}) to (.+)`),
    read: ([key = '', to = '']) => ({ kind: 'move', key, to }),
  },
  {
    form: 'Comment on KEY: TEXT',
    pattern: text(`Comment on (${KEY}):\\s+(.+)`),
    read: ([key = '', body = '']) => ({ kind: 'comment', key, body }),
  },
  {
    form: 'Assign KEY to me, NAME or EMAIL',
    pattern: line(`Assign (${KEY}) to (.+)`),
    read: ([key = '', to = '']) => ({ kind: 'assign', key, to }),
  },
  {
    form: 'Unassign KEY',
    pattern: line(`Unassign (${KEY})`),
    read: ([key = '']) => ({ kind: 'assign', key, to: null }),
  },
  {
    form: 'Rename KEY to SUMMARY',
    pattern: line(`Rename (${KEY}) to (.+)`),
    read: ([key = '', summary = '']) => ({ kind: 'rename', key, summary }),
  },
  {
    form: 'Describe KEY: TEXT',
    pattern: text(`Describe (${KEY}):\\s+(.+)`),
    read: ([key = '', body = '']) => ({ kind: 'describe', key, body }),
  },
  {
    form: 'Create TYPE in PROJECT: SUMMARY',
    pattern: text(`Create ([^\\n:]+?) in (${PROJECT}): ([^\\n]+)(?:\\n+(.+))?`),
    read: ([type = '', project = '', summary = '', body]) => ({
      kind: 'create',
      type,
      project,
      summary,
      ...(body ? { body } : {}),
    }),
  },
  {
    form: 'Create TYPE under KEY: SUMMARY',
    pattern: text(`Create ([^\\n:]+?) under (${KEY}): ([^\\n]+)(?:\\n+(.+))?`),
    read: ([type = '', parent = '', summary = '', body]) => ({
      kind: 'create',
      type,
      project: parent.replace(/-\d+$/, ''),
      parent,
      summary,
      ...(body ? { body } : {}),
    }),
  },
];

export const JIRA_CHANGE_FORMS = FORMS.map(({ form }) => `\`${form}\``).join(', ');

export const parseJiraChange = (change: string): JiraChange => {
  for (const { pattern, read } of FORMS) {
    const found = pattern.exec(change.trim());

    if (found) return read(found.slice(1));
  }

  throw new Error(
    `Write one Jira change in one of these forms: ${JIRA_CHANGE_FORMS}. A new ticket’s description goes on the lines below its summary.`,
  );
};

type Mover = Pick<JiraView, 'transitions' | 'transition'>;

export const moveIssue = async (jira: Mover, key: string, to: string) => {
  const moves = await jira.transitions(key);
  const move = moves.find(({ status }) => status.toLowerCase() === to.toLowerCase());

  if (!move) {
    throw new RequestError(
      'invalid-request',
      `Jira can’t move ${key} there. It can move to: ${moves.map(({ status }) => status).join(', ')}.`,
    );
  }

  await jira.transition(key, move.id);

  return move.status;
};

const personNamed = async (jira: JiraView, key: string, name: string) => {
  if (name.toLowerCase() === 'me') {
    return { accountId: (await jira.issue(key)).viewer, name: 'you' };
  }

  const people = await jira.users(key, name);
  const exact = people.filter((person) => person.name.toLowerCase() === name.toLowerCase());
  const [person, ...others] = exact.length ? exact : people;

  if (!person) throw new Error(`Jira knows nobody called ${name} who can take ${key}.`);

  if (others.length) {
    throw new Error(
      `More than one person matches ${name}: ${people.map((each) => each.name).join(', ')}. Use their email.`,
    );
  }

  return person;
};

const assign = async (jira: JiraView, key: string, to: string | null) => {
  if (to === null) {
    await jira.assign(key, null);

    return `${key} has no assignee now.`;
  }

  const { accountId, name } = await personNamed(jira, key, to);

  await jira.assign(key, accountId);

  return `${key} is assigned to ${name} now.`;
};

export const makeJiraChange = async (jira: JiraView, change: JiraChange) => {
  switch (change.kind) {
    case 'move':
      return `${change.key} is now ${await moveIssue(jira, change.key, change.to)}.`;
    case 'comment':
      await jira.comment(change.key, change.body);

      return `The comment is on ${change.key}.`;
    case 'assign':
      return assign(jira, change.key, change.to);
    case 'rename':
      await jira.rename(change.key, change.summary);

      return `${change.key} is now called ${change.summary}.`;
    case 'describe': {
      const { description } = await jira.issue(change.key);

      await jira.describe(change.key, { body: change.body, base: description });

      return `${change.key} has the new description.`;
    }
    case 'create': {
      const { kind: _kind, ...input } = change;

      return `Jira made ${await jira.create(input)}.`;
    }
  }
};
