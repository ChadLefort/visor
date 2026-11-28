/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { EditorView } from '@codemirror/view';
import { useQuery } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { JiraIssueDetail } from '@visor/shared/jira-panel';
import { toastViews } from '@visor/ui/toast';
import type { FC } from 'react';

// Loaded up front, so the card's own import of the editor resolves within openEditor's act.
import '~/web/shared/markdown-editor/MarkdownEditor';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { IssueDescription } from './IssueDescription';
import { issueOptions } from './queries';

const KEY = 'PROJ-9';

const detail = (changes: Partial<JiraIssueDetail> = {}): JiraIssueDetail => ({
  key: KEY,
  summary: 'Fixture issue',
  status: 'In Progress',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-15T12:00:00Z',
  url: `https://example.atlassian.net/browse/${KEY}`,
  viewer: 'owner',
  description: 'Ship it',
  descriptionEditable: true,
  labels: [],
  subtasks: [],
  comments: [],
  ...changes,
});

// The card as the issue page shows it: whatever the issue's read last said.
const Card: FC = () => {
  const issue = useQuery(issueOptions(KEY)).data;

  return issue ? <IssueDescription issue={issue} mentions={undefined} /> : null;
};

// Jira as the page sees it: each save is recorded, and refused while `refuse` holds a reason.
const openCard = async (issue = detail()) => {
  const saves: unknown[] = [];
  const state = { issue, refuse: '' };

  const view = await renderWebComponent(<Card />, {
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === `/api/jira/issues/${KEY}/description`) {
        const input = (await request.json()) as { body: string };

        saves.push(input);

        if (state.refuse) return Response.json({ error: state.refuse }, { status: 409 });

        state.issue = { ...state.issue, description: input.body };

        return Response.json({ ok: true });
      }

      if (pathname === `/api/jira/issues/${KEY}`) return Response.json(state.issue);

      return undefined;
    },
  });

  await screen.findByText(issue.description || 'No description.');

  return { ...view, saves, state };
};

// Opens the editor and waits inside one act while its code arrives. React queues its retry in the
// act that was open when the code came, so a click in an act of its own would leave the stand-in.
const openEditor = () =>
  act(async () => {
    screen.getByRole('button', { name: 'Edit description' }).click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

const editor = () =>
  waitFor(() => {
    const dom = document.querySelector<HTMLElement>('.description-editor .cm-editor');
    const view = dom && EditorView.findFromDOM(dom);

    if (!view) throw new Error('No description editor yet.');

    return view;
  });

// Writes as typing does, through the editor, so the form hears it as an edit.
const write = async (text: string) => {
  const view = await editor();

  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
};

it('edits the description as Markdown and sends the one it started from', async () => {
  const card = await openCard();

  await openEditor();
  expect((await editor()).state.doc.toString()).toBe('Ship it');

  await write('Ship it **today**');
  await card.user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(document.querySelector('.description-editor')).toBeNull());
  expect(card.saves).toEqual([{ body: 'Ship it **today**', base: 'Ship it' }]);
  expect((await screen.findByText('today')).tagName).toBe('STRONG');
});

it('shows the issue’s own images in the description and in Preview, and nothing else', async () => {
  const description =
    'Look\n\n![shot.png](/api/jira/attachments/10010)\n\n![local](/tmp/private.png)';

  const card = await openCard(detail({ description: 'Look' }));

  const sources = () =>
    [...document.querySelectorAll('.feed-card img')].map((image) => image.getAttribute('src'));

  act(() => card.queryClient.setQueryData(issueOptions(KEY).queryKey, detail({ description })));
  await waitFor(() => expect(sources()).toEqual(['/api/jira/attachments/10010']));
  expect(screen.getByText('[Image not loaded: local]')).toBeTruthy();

  await openEditor();
  await card.user.click(screen.getByRole('tab', { name: 'Preview' }));
  await waitFor(() =>
    expect(
      [...document.querySelectorAll('.markdown-editor-preview img')].map((image) =>
        image.getAttribute('src'),
      ),
    ).toEqual(['/api/jira/attachments/10010']),
  );
});

it('keeps the draft open when Jira changed the description meanwhile', async () => {
  const card = await openCard();

  card.state.refuse = 'The description changed in Jira since you started editing.';
  await openEditor();
  await write('Mine');
  await card.user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ title: "Couldn't save the description", kind: 'error' }),
    ),
  );
  expect((await editor()).state.doc.toString()).toBe('Mine');
});

it('says why a description Markdown can’t keep stays in Jira, and offers no editor', async () => {
  const reason = "Visor can't edit this description without losing its tables.";
  const card = await openCard(detail({ descriptionLocked: reason }));

  await card.user.click(screen.getByRole('button', { name: 'Edit description' }));
  expect(screen.getByRole('status').textContent).toContain(reason);
  expect(screen.getByRole('link', { name: 'Edit it in Jira' }).getAttribute('href')).toBe(
    `https://example.atlassian.net/browse/${KEY}`,
  );
  expect(document.querySelector('.description-editor')).toBeNull();
});

it('offers no edit when Jira doesn’t let the owner change the description', async () => {
  await openCard(detail({ descriptionEditable: false }));

  expect(screen.queryByRole('button', { name: 'Edit description' })).toBeNull();
});
