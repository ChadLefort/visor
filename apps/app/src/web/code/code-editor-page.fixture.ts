import type { Page, TestType } from '@playwright/test';
import {
  expect,
  test as editorTest,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { fakeBackend, typeSequence } from '@visor/testing/browser/browser.fixture';
import * as z from 'zod';

const agentBackend = () => {
  const asks: string[] = [];
  const askedOf: string[] = [];
  const started: { content: string; folder: string }[] = [];
  const commentChanges: { action: string; id: string }[] = [];
  const state = { askFails: false, chatFails: false, answered: Promise.resolve() };

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/chats') {
      if (state.chatFails) return Response.json({ error: 'No chats today' }, { status: 500 });

      const { content, folder: directory } = (await request.json()) as {
        content: string;
        folder: string;
      };

      started.push({ content, folder: directory });

      return Response.json({ ...generalTicket, key: 'CHAT-1', summary: 'A new chat' });
    }

    if (/^\/api\/tickets\/DEMO-\d\/messages$/.test(pathname)) {
      const { content } = (await request.json()) as { content: string };

      asks.push(content);
      askedOf.push(pathname.split('/')[3] ?? '');
      await state.answered;

      return state.askFails
        ? Response.json({ error: 'The agent is away' }, { status: 500 })
        : Response.json({ ok: true });
    }

    if (pathname === '/api/tickets/DEMO-1/code-comment') {
      commentChanges.push((await request.json()) as { action: string; id: string });

      return Response.json({ ...generalTicket, key: 'DEMO-1' });
    }

    return undefined;
  };

  return {
    handleRequest,
    asks,
    askedOf,
    started,
    commentChanges,
    holdAsks: () => {
      const { promise, resolve } = Promise.withResolvers<void>();

      state.answered = promise;

      return resolve;
    },
    failAsks: () => {
      state.askFails = true;
    },
    failChats: () => {
      state.chatFails = true;
    },
  };
};

type EditorBackend =
  typeof editorTest extends TestType<infer Fixtures, infer _Workers>
    ? Fixtures extends { openEditor: (...args: never[]) => Promise<infer Backend> }
      ? Backend
      : never
    : never;

type CodeOptions = {
  search?: string;
  head?: string;
};

export const test = editorTest.extend<{
  openCode: (options?: CodeOptions) => Promise<ReturnType<typeof agentBackend> & EditorBackend>;
}>({
  openCode: async ({ page, openEditor }, use) => {
    await use(async ({ search, head } = {}) => {
      const agent = agentBackend();

      await fakeBackend(page, agent.handleRequest);

      const editor = await openEditor({
        search,
        head,
        entry: new URL('./FileEditor.fixture.tsx', import.meta.url),
      });

      return { ...editor, ...agent };
    });
  },
});

export { expect };

export const keys = (page: Page, typed: string) =>
  /^[a-z0-9 ]+$/i.test(typed) ? typeSequence(page, typed) : page.keyboard.type(typed);

export const ex = async (page: Page, command: string) => {
  await page.keyboard.type(`:${command}`);
  await page.keyboard.press('Enter');
};

export const chips = (page: Page) => page.locator('.image-chip');

export const cards = (page: Page) => page.locator('.cm-content .review-comment');

export const commentBox = (page: Page) => page.locator('.cm-content .review-comment-editor');

export const boxLabel = (page: Page) => commentBox(page).locator('label').first();

export const lineBeforeBox = (page: Page) =>
  page
    .locator('.file-editor-comment')
    .filter({ has: page.locator('.review-comment-editor') })
    .locator('xpath=preceding-sibling::*[1]');

export const boxFocused = (page: Page) =>
  expect(commentBox(page).locator('.cm-content')).toBeFocused();

export const typeInBox = async (page: Page, text: string) => {
  await boxFocused(page);
  await page.keyboard.type(text);
};

export const pressBoxButton = (page: Page, name: string) =>
  page.locator('.file-editor-comment button', { hasText: name }).click();

export const boxText = (page: Page) =>
  page
    .locator('.review-comment-editor .cm-line')
    .evaluateAll((lines) =>
      lines.map((row) => (row.querySelector('.cm-placeholder') ? '' : row.textContent)).join('\n'),
    );

export const lineNumber = (page: Page, number: string) =>
  page.locator('.cm-lineNumbers .cm-gutterElement').getByText(number, { exact: true });

export const centerOf = async (page: Page, number: string) => {
  const {
    x = 0,
    y = 0,
    width = 0,
    height = 0,
  } = (await lineNumber(page, number).boundingBox()) ?? {};

  return { x: x + width / 2, y: y + height / 2, right: x + width };
};

const SettingsSchema = z.object({ state: z.record(z.string(), z.unknown()) });

export const savedEditorSetting = async (page: Page, name: string) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:editor:settings'));

  return SettingsSchema.parse(JSON.parse(saved ?? 'null')).state[name];
};

export const drawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
