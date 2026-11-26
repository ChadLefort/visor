import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { Button } from './controls';
import { toast, type ToastKind, type ToastOptions, toastQueue } from './toast';
import { Toasts } from './Toasts';

type Raised = { kind: ToastKind; title: string } & ToastOptions;

const RAISE: Record<ToastKind, (title: string, options?: ToastOptions) => string> = {
  neutral: toast.show,
  success: toast.success,
  working: (title) =>
    toast.promise(new Promise(() => {}), { working: title, success: '', error: '' }),
  info: toast.info,
  warning: toast.warning,
  error: toast.error,
};

const undo = { label: 'Undo', onPress: () => {} };
const tryAgain = { label: 'Try again', onPress: () => {} };

// Raises the story's toasts in the app's queue, oldest first, and clears them when it leaves.
const Raise = ({ toasts }: { toasts: Raised[] }) => {
  useEffect(() => {
    for (const { kind, title, ...options } of toasts) RAISE[kind](title, options);

    return () => toastQueue.clear();
  }, [toasts]);

  return <Toasts />;
};

const meta = {
  title: 'Overlays/Toasts',
  component: Raise,
  parameters: { layout: 'fullscreen' },
  args: { toasts: [] },
} satisfies Meta<typeof Raise>;

export default meta;
type Story = StoryObj<typeof meta>;

const shows = (title: string) => async () => {
  await waitFor(async () => {
    await expect(within(document.body).getByRole('alertdialog', { name: title })).toBeVisible();
  });
};

export const Neutral: Story = {
  args: { toasts: [{ kind: 'neutral', title: 'Dismissed PROJ-1042', action: undo }] },
  play: shows('Dismissed PROJ-1042'),
};

export const Success: Story = {
  args: { toasts: [{ kind: 'success', title: 'Workflow imported' }] },
};

export const Working: Story = {
  args: { toasts: [{ kind: 'working', title: 'Starting 3 workflows' }] },
};

export const Info: Story = {
  args: {
    toasts: [
      {
        kind: 'info',
        title: 'Tower is back online',
        detail: 'Its chats and Needs you items are syncing again.',
      },
    ],
  },
};

export const Warning: Story = {
  args: {
    toasts: [
      {
        kind: 'warning',
        title: 'Automatic runs are paused',
        detail: 'Crons and the heartbeat wait until you resume them.',
        action: { label: 'Resume', onPress: () => {} },
      },
    ],
  },
};

export const Failed: Story = {
  name: 'Error',
  args: {
    toasts: [
      {
        kind: 'error',
        title: "Couldn't ask ada to review",
        detail: "GitHub said the author of a pull request can't review it.",
        action: tryAgain,
      },
    ],
  },
  play: shows("Couldn't ask ada to review"),
};

export const Stack: Story = {
  args: {
    toasts: [
      { kind: 'neutral', title: 'Dismissed PROJ-1042', action: undo },
      { kind: 'working', title: 'Starting 3 workflows' },
      {
        kind: 'error',
        title: "Couldn't ask ada to review",
        detail: "GitHub said the author of a pull request can't review it.",
        action: tryAgain,
      },
      { kind: 'success', title: 'Copied the branch name' },
    ],
  },
  play: async () => {
    await shows('Copied the branch name')();
    await expect(within(document.body).getAllByRole('alertdialog')).toHaveLength(3);
  },
};

export const LongMessage: Story = {
  args: {
    toasts: [
      {
        kind: 'error',
        title: "Couldn't move PROJ-1051 to Review because its pull request has unresolved checks",
        detail:
          'Jira said the transition needs every required check on refs/heads/proj-1051-gate-pull-requests-on-the-new-audit to pass first.',
        action: tryAgain,
      },
    ],
  },
};

export const WorkingToSuccess: Story = {
  render: () => {
    const run = () =>
      toast.promise(new Promise((resolve) => setTimeout(resolve, 1500)), {
        working: 'Importing the workflow',
        success: 'Workflow imported',
        error: "Couldn't import the workflow",
      });

    return (
      <>
        <Button className="button" onPress={run}>
          Import workflow
        </Button>
        <Raise toasts={[]} />
      </>
    );
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Import workflow' }));
    await shows('Importing the workflow')();
    await waitFor(shows('Workflow imported'), { timeout: 4000 });
  },
};

export const Phone: Story = {
  ...Stack,
  globals: { viewport: { value: 'mobile2', isRotated: false } },
};
