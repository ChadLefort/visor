import type { Page } from '@playwright/test';

import { PopupRequestSchema } from '../popup-protocol';
import { BINDING, CODE, CROWDED_TITLES, expect, PAIRING, POPUP_VIEW, test } from './page.fixture';

test.use(POPUP_VIEW);

// The button named `label` by its aria-label, or else by its text: a trigger labelled by its field
// as well is still known by what it says.
const buttonCalled = (page: Page, label: string) =>
  page
    .locator(`button[aria-label=${JSON.stringify(label)}]`)
    .or(page.locator('button:not([aria-label])', { hasText: new RegExp(`^\\s*${label}\\s*$`) }));

// Presses a button from the keyboard once it's enabled.
const pressButton = async (page: Page, label: string) => {
  const button = buttonCalled(page, label);

  await expect(button).toBeEnabled();
  await button.focus();
  await page.keyboard.press('Enter');
};

const textAppears = (page: Page, text: string) => expect(page.locator('body')).toContainText(text);

const commands = (page: Page) => page.evaluate('fixture.commands');

const enterCode = async (page: Page, code = CODE) => {
  await page.locator('input[name=code]').fill(code);
  await pressButton(page, 'Allow access to 127.0.0.1');
};

const chooseConversation = async (page: Page) => {
  await textAppears(page, 'Fixture conversation');
  await page.locator('input[type=radio]').first().focus();
  await page.keyboard.press(' ');
  await pressButton(page, 'Use conversation');
  await textAppears(page, 'Capture page');
};

const CONNECT = {
  action: 'connect',
  tabId: 7,
  origin: PAIRING.origin,
  key: BINDING.key,
  receiverId: BINDING.receiverId,
};

test('pairs from a desktop code in a user gesture and captures the source tab', async ({
  page,
  openPopup,
}) => {
  await openPopup();
  await page.keyboard.press('Tab');
  await expect(page.locator('input[name=code]')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-tab-focus');
  await enterCode(page);
  await textAppears(page, 'Fixture conversation');
  expect(await page.evaluate('fixture.permissions')).toEqual([
    { origins: ['http://127.0.0.1/*'], gesture: true },
  ]);
  await expect(page.locator('input[name=code]')).toHaveCount(0);
  await expect(buttonCalled(page, 'Use conversation')).toBeDisabled();
  await chooseConversation(page);
  await expect(page.locator('.capture-warning')).toHaveText(
    'Captures aren’t redacted. Check for sensitive information.',
  );
  expect(
    await page.evaluate(`['Capture page', 'Pick element'].every(label => {
      const button = Array.from(document.querySelectorAll('button')).find(item => item.textContent.trim() === label);
      return Boolean(document.querySelector('.capture-warning').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
    })`),
  ).toBe(true);
  await pressButton(page, 'Capture page');
  await textAppears(page, 'Capture added to draft');

  const sent = await commands(page);

  if (!Array.isArray(sent)) throw new Error('Missing commands.');

  for (const command of sent) expect(PopupRequestSchema.safeParse(command).success).toBe(true);

  expect(sent).toContainEqual(CONNECT);
  expect(sent).toContainEqual({ action: 'capture', tabId: 7 });
  await pressButton(page, 'Change conversation');
  await textAppears(page, 'Use conversation');
  await expect(page.locator('[aria-label="Connected conversation"]')).toHaveCount(0);
  await pressButton(page, 'Disconnect');
  await textAppears(page, 'Connection code');
});

test('Tab reaches the conversation list before anything is chosen', async ({ page, openPopup }) => {
  await openPopup({ paired: true, conversations: CROWDED_TITLES.slice(0, 4) });
  await textAppears(page, 'Standup');

  const order: unknown[] = [];

  for (let index = 0; index < 3; index++) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate(
        "document.activeElement.type === 'radio' ? 'radio' : (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim())",
      ),
    );
  }

  expect(order).toEqual([
    expect.stringContaining('Mac Studio'),
    'Refresh instances and conversations',
    'radio',
  ]);
  await page.keyboard.press(' ');
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveText('Use conversation');
  await page.keyboard.press('Enter');
  await textAppears(page, 'Capture page');
  expect(await commands(page)).toContainEqual(CONNECT);
});

test('a capture shows its progress on the pressed button and its result under the actions', async ({
  page,
  openPopup,
}) => {
  await openPopup({ connected: true, deferCapture: true });
  await pressButton(page, 'Capture page');
  await textAppears(page, 'Capturing…');
  expect(
    await page.evaluate(
      "Array.from(document.querySelectorAll('.actions button')).map(button => [button.textContent.trim(), button.disabled])",
    ),
  ).toEqual([
    ['Capturing…', true],
    ['Pick element', true],
  ]);
  await page.evaluate('fixture.finishCapture()');
  await textAppears(page, 'Capture added to draft');
  await expect(page.locator('.actions + *')).toHaveAttribute('role', 'status');
});

test('a failed pairing check offers to reconnect with a new code', async ({ page, openPopup }) => {
  await openPopup({ paired: true, pairStatusError: true });
  await textAppears(page, 'Visor host access was removed');
  await pressButton(page, 'Reconnect');
  await expect(page.locator('input[name=code]')).toBeAttached();
  expect(await commands(page)).toContainEqual({ action: 'forget' });
});

test('lists synced instances, prevents offline selection and discovers only the selected destination', async ({
  page,
  openPopup,
}) => {
  await openPopup({ paired: true });
  await textAppears(page, 'Fixture conversation');
  await page.locator('.select-trigger').focus();
  await page.keyboard.press('Enter');
  await textAppears(page, 'Offline laptop');
  await expect(page.getByRole('option').filter({ hasText: 'Offline laptop' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await textAppears(page, 'Tower conversation');
  expect(await page.evaluate('fixture.permissions')).toEqual([]);
  expect(await commands(page)).toContainEqual({
    action: 'discover',
    origin: 'https://tower.example',
  });
});

test('a background refresh of the conversations leaves Refresh pressable', async ({
  page,
  openPopup,
}) => {
  await openPopup({ paired: true });

  const discoveries = async () =>
    Number(
      await page.evaluate(
        "fixture.commands.filter(command => command.action === 'discover').length",
      ),
    );

  await textAppears(page, 'Fixture conversation');

  const asked = await discoveries();

  await page.evaluate('fixture.holdDiscovery = true');
  await expect.poll(discoveries).toBeGreaterThan(asked);
  await expect(page.locator('[aria-label="Refresh instances and conversations"]')).toBeEnabled();
});

test('permission discovery stays pending with disabled controls until Chrome replies', async ({
  page,
  openPopup,
}) => {
  await openPopup({ deferPermission: true });
  await enterCode(page);
  await textAppears(page, 'Connecting…');
  await expect(page.locator('button').first()).toBeDisabled();
  await expect(page.locator('input').first()).toBeDisabled();
  expect(await page.evaluate("fixture.commands.some(command => command.action === 'pair')")).toBe(
    false,
  );
  await page.evaluate('fixture.grant(true)');
  await textAppears(page, 'Fixture conversation');
});

test('an unconfirmed capture shows a desktop delivery error, never success', async ({
  page,
  openPopup,
}) => {
  await openPopup({ connected: true, captureError: true });
  await textAppears(page, 'Capture page');
  await pressButton(page, 'Capture page');
  await textAppears(page, 'Open this instance in the Visor desktop app');
  await expect(page.locator('body')).not.toContainText('Capture added to draft');
  await expect(page.getByRole('alert')).toContainText('desktop app');
});

test('malformed worker replies fail closed', async ({ page, openPopup }) => {
  await openPopup({ malformed: true });
  await expect(page.getByRole('alert')).toBeAttached();
  expect(
    await page.evaluate(
      "fixture.commands.some(command => ['connect', 'capture'].includes(command.action))",
    ),
  ).toBe(false);
  expect(await page.evaluate('fixture.permissions')).toEqual([]);
});

test('restricted sources explain why without a picker or an error', async ({ page, openPopup }) => {
  await openPopup({ paired: true, sourceUrl: 'chrome://extensions/' });
  await textAppears(page, 'Chrome’s own pages can’t be captured');
  await expect(page.locator('[role=alert]')).toHaveCount(0);
  await expect(page.locator('[role=radiogroup], .select-trigger')).toHaveCount(0);
  expect(
    await page.evaluate(
      "fixture.commands.some(command => ['connect', 'capture'].includes(command.action))",
    ),
  ).toBe(false);
  expect(await page.evaluate('fixture.permissions')).toEqual([]);
});

test('picking sends pick for the source tab and closes the popup', async ({ page, openPopup }) => {
  await openPopup({ connected: true });
  await textAppears(page, 'Pick element');
  await pressButton(page, 'Pick element');
  await expect.poll(() => page.evaluate('fixture.closed')).toBe(true);
  expect(await commands(page)).toContainEqual({ action: 'pick', tabId: 7 });
});

test('offline disconnect keeps its revocation warning visible after forgetting the local pairing', async ({
  page,
  openPopup,
}) => {
  await openPopup({ connected: true, forgetError: true });
  await textAppears(page, 'Capture page');
  await pressButton(page, 'Disconnect');
  await textAppears(page, 'Connection code');
  await expect(page.getByRole('alert')).toContainText(
    'Disconnected here, but Visor couldn’t revoke access. Revoke it in Settings › Browser extension.',
  );
  await expect(page.locator('[aria-label="Connected conversation"]')).toHaveCount(0);
  await pressButton(page, 'Dismiss');
  await expect(page.locator('[role=alert]')).toHaveCount(0);
});

test('source origin changes invalidate the popup destination', async ({ page, openPopup }) => {
  await openPopup({ connected: true });
  await textAppears(page, 'Capture page');
  await page.evaluate(
    "fixture.changed.forEach(listener => listener(7, { url: 'https://other.example/page' }))",
  );
  await textAppears(page, 'This tab moved to another site');
  await expect(
    page.locator('[aria-label="Connected conversation"], [role=alert], [role=radiogroup]'),
  ).toHaveCount(0);
  expect(
    await page.evaluate("fixture.commands.some(command => command.action === 'capture')"),
  ).toBe(false);
});

test('multiple desktop windows require an explicit receiver choice', async ({
  page,
  openPopup,
}) => {
  const receivers = [
    { id: BINDING.receiverId, name: 'First desktop' },
    { id: crypto.randomUUID(), name: 'Second desktop' },
  ];

  await openPopup({
    paired: true,
    receivers,
    conversations: ['Fixture conversation', 'Other conversation'],
  });
  await textAppears(page, 'Fixture conversation');
  await page.locator('input[type=radio]').first().focus();
  await page.keyboard.press(' ');
  await expect(buttonCalled(page, 'Use conversation')).toBeDisabled();
  await pressButton(page, 'Choose a desktop window');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await pressButton(page, 'Use conversation');
  await textAppears(page, 'Capture page');
  expect(await commands(page)).toContainEqual({ ...CONNECT, receiverId: receivers[1]?.id });
});

test('one desktop window is automatic and needs no receiver picker', async ({
  page,
  openPopup,
}) => {
  await openPopup({ paired: true });
  await textAppears(page, 'Fixture conversation');
  await expect(page.locator('body')).not.toContainText('Desktop window');
  await chooseConversation(page);
  expect(await commands(page)).toContainEqual(CONNECT);
});

for (const initial of ['missing', 'replaced'])
  test(`destination discovery recovers a ${initial} desktop without refreshing or losing the conversation`, async ({
    page,
    openPopup,
  }) => {
    await openPopup({
      paired: true,
      receivers: initial === 'missing' ? [] : [{ id: BINDING.receiverId, name: 'Old desktop' }],
    });

    const receiver = { id: crypto.randomUUID(), name: 'New desktop' };

    await textAppears(page, 'Fixture conversation');
    await page.locator('input[type=radio]').first().focus();
    await page.keyboard.press(' ');
    await page.evaluate(`fixture.receivers = [${JSON.stringify(receiver)}]`);
    await expect
      .poll(() =>
        page.evaluate(
          "fixture.commands.filter(command => command.action === 'discover').length > 1",
        ),
      )
      .toBe(true);
    await expect(page.locator('input[type=radio]').first()).toBeChecked();
    await pressButton(page, 'Use conversation');
    await textAppears(page, 'Capture page');
    expect(await commands(page)).toContainEqual({ ...CONNECT, receiverId: receiver.id });
  });
