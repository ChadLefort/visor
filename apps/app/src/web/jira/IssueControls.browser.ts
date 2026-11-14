import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

// Ordering, refusals beside other changes and the sidebar are in IssueControls.test.tsx; here is
// what a move or an assignee shows on the page while Jira is still working.
const open = async (page: Page, openFixture: OpenFixture) => {
  await openFixture(new URL('../panels/ChoiceMenus.fixture.tsx', import.meta.url));
  await page.evaluate(() => {
    document.body.dataset.holdStatus = 'true';
    document.body.dataset.holdAssignee = 'true';
  });
};

// Answers the change Jira is working on, once it's waiting for `name`.
const answer = async (
  page: Page,
  kind: 'status' | 'assignee',
  name: string,
  outcome: 'ok' | 'fail',
) => {
  await expect(page.locator('body')).toHaveAttribute(`data-${kind}-held`, name);
  await page.evaluate(
    ({ event, detail }) => {
      document.dispatchEvent(new CustomEvent(event, { detail }));
    },
    { event: `answer-${kind}`, detail: outcome },
  );
};

const status = (page: Page) => page.locator('.issue-status-button');
const assignee = (page: Page) => page.locator('.issue-assignee-button');

const assignedTo = (page: Page, name: string) =>
  expect(assignee(page)).toHaveAccessibleName(`Assignee: ${name}. Change assignee`);

test('a move shows on the issue while Jira works, and a refused one goes back with its reason', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  await status(page).click();
  await page.locator('[role="menuitem"][data-key="status-3"]').click();
  await expect(status(page)).toHaveText('Status 3');
  await expect(status(page)).toBeEnabled();

  await answer(page, 'status', 'Status 3', 'ok');
  await expect(page.locator('body')).toHaveAttribute('data-mutation', /status-3/);
  await expect(status(page)).toHaveText('Status 3');

  await status(page).click();
  await page.locator('[role="menuitem"][data-key="status-7"]').click();
  await expect(status(page)).toHaveText('Status 7');

  await answer(page, 'status', 'Status 7', 'fail');
  await expect(
    page.getByRole('alertdialog', { name: "Couldn't move PROJ-42 to Status 7" }),
  ).toContainText('Jira said no: You must fill in Resolution.');
  await expect(status(page)).toHaveText('Status 3');
});

test('an assignee shows at once, and a refused one puts the last one back', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);

  await assignee(page).click();
  await expect(page.locator('input:focus')).toBeAttached();
  await page.keyboard.insertText('Person 4');
  await page.getByRole('menuitem', { name: 'Person 4', exact: true }).click();
  await assignedTo(page, 'Person 4');
  await expect(assignee(page)).toBeFocused();

  await answer(page, 'assignee', 'Person 4', 'ok');
  await expect(page.locator('body')).toHaveAttribute('data-mutation', /person-4/);

  await assignee(page).click();
  await page.getByRole('menuitem', { name: 'Unassign' }).click();
  await assignedTo(page, 'Unassigned');

  await answer(page, 'assignee', 'nobody', 'fail');
  await expect(page.getByRole('alertdialog', { name: "Couldn't unassign PROJ-42" })).toContainText(
    'Jira said no: User cannot be assigned issues.',
  );
  await assignedTo(page, 'Person 4');
});
