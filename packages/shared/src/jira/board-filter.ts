import type { JiraIssue } from './jira-panel';

export type JiraBoardFilter = { text: string; people: readonly string[]; types: readonly string[] };

export const assigneeId = (issue: Pick<JiraIssue, 'assignee'>) => issue.assignee?.accountId ?? '';

const byName = (a: string, b: string) => a.localeCompare(b);

export const boardHolds = (issue: JiraIssue, { text, people, types }: JiraBoardFilter) => {
  const typed = text.trim().toLowerCase();

  return (
    (!people.length || people.includes(assigneeId(issue))) &&
    (!types.length || types.includes(issue.type)) &&
    `${issue.key} ${issue.parent?.key ?? ''} ${issue.summary}`.toLowerCase().includes(typed)
  );
};

export const boardPeople = (issues: JiraIssue[]) =>
  [...new Map(issues.map((issue) => [assigneeId(issue), issue.assignee])).entries()]
    .map(([id, person]) => ({ id, person }))
    .sort((a, b) => {
      if (!a.person || !b.person) return Number(Boolean(a.person)) - Number(Boolean(b.person));

      return byName(a.person.name, b.person.name);
    });

export const boardTypes = (issues: JiraIssue[], filter: JiraBoardFilter) => {
  const counts = new Map<string, number>();

  for (const issue of issues.filter((item) => boardHolds(item, { ...filter, types: [] }))) {
    counts.set(issue.type, (counts.get(issue.type) ?? 0) + 1);
  }

  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => byName(a.name, b.name));
};
