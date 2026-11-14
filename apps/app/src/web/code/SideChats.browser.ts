// In a real browser: the leader keys bring back the Code view's side chat. The toolbar and its menu
// are in SideChats.test.tsx; the leader keys need trusted events.
import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';

const button = (page: Page) => page.locator('.code-toolbar [aria-label="Side chats"]');

const drawer = (page: Page) => page.locator('.side-chat [role="dialog"]');

// Space a s from the toolbar's button. Closing the drawer or menu hands focus back there in its own
// time, and focus arriving mid-sequence cancels a leader key, so it's there before the keys start.
const reopenKeys = async (page: Page) => {
  await button(page).focus();
  await expect(button(page)).toBeFocused();
  await typeSequence(page, ' as');
};

const close = async (page: Page) => {
  await page.locator('.side-chat [aria-label="Close side chat"]').click();
  await expect(page.locator('.side-chat')).toHaveCount(0);
};

test('Space a s brings a closed side chat back, or the menu ready for Enter on the newest', async ({
  page,
  openFixture,
}) => {
  // Wide enough for Vim's keys, which phones go without, as the default viewport is.
  await openFixture(new URL('./SideChats.fixture.tsx', import.meta.url));
  await expect(page.locator('.code-toolbar')).toBeAttached();

  await page.evaluate('window.startFromCode()');
  await expect(drawer(page)).toContainText('Answering why so slow?');
  await close(page);

  // One chat opens straight away.
  await reopenKeys(page);
  await expect(drawer(page)).toContainText('Answering why so slow?');
  await close(page);

  // Several open the menu, ready for Enter on the newest.
  await page.evaluate('window.addOlderChat()');
  await expect(button(page)).toHaveAttribute('aria-haspopup');
  await reopenKeys(page);
  await expect(page.locator('[role="menu"] [role="menuitem"]')).toHaveCount(2);
  await expect(page.locator('[role="menu"]:focus-within')).toBeAttached();
  await page.keyboard.press('Enter');
  await expect(drawer(page)).toContainText('Answering why so slow?');
});
