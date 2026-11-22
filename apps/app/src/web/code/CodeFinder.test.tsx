/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, fireEvent, getConfig, screen, waitFor } from '@testing-library/react';
import { EditorHostContext } from '@visor/editor/host';
import { editorSettings } from '@visor/editor/settings/store';
import { restoreAfterTest } from '@visor/testing/render.fixture';
import { available, runShortcut } from '@visor/ui/commands/registry';
import { isMac } from '@visor/ui/keys/keymap';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { FILES, finderProject } from './code-finder-server.fixture';
import { editorHost } from './editor-host';
import { HostedCodeFinder } from './HostedCodeFinder';

// Replacing through the real route and FFF on a real folder. The picker's Vim keys, the leader keys,
// real clicks and open editors stay in CodeFinder.browser.ts.

type Options = { editingOff?: boolean; files?: Record<string, string> };

const mod = (key: string) => (isMac() ? `{Meta>}${key}{/Meta}` : `{Control>}${key}{/Control}`);

const one = <T extends Element = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);

  if (!found) throw new Error(`Nothing matches ${selector}.`);

  return found;
};

const textOf = (selector: string) =>
  [...document.querySelectorAll(selector)].map((item) => item.textContent ?? '');

// The finder keeps the last search's rows up while the next loads, which can look the same, so
// anything read from the rows or the count waits for the search to have finished.
const settled = () => Boolean(document.querySelector('.finder-results:not([aria-busy])'));

const replaceCount = () => (settled() ? textOf('.finder-prompt .finder-count').at(-1) : undefined);

const countIs = (expected: string) => waitFor(() => expect(replaceCount()).toBe(expected));

// Each row's text, with what's replaced marked.
const rowText = (row: Element) =>
  [...row.querySelectorAll('.finder-text, .finder-name, .finder-replace-note')]
    .map((part) =>
      part.querySelector('del, ins')
        ? [...part.childNodes]
            .map((node) => {
              if (node.nodeName === 'DEL') return `[-${node.textContent}-]`;

              return node.nodeName === 'INS' ? `{+${node.textContent}+}` : node.textContent;
            })
            .join('')
        : part.textContent,
    )
    .join(' ');

const rowsAre = (expected: string[]) =>
  waitFor(() => {
    expect(settled()).toBe(true);
    expect([...document.querySelectorAll('.finder-row')].map(rowText)).toEqual(expected);
  });

const resultIs = (expected: string) =>
  waitFor(() =>
    expect(textOf('.finder-replace-result[role="status"]').join('')).toStartWith(expected),
  );

const searchField = () => screen.getByLabelText<HTMLInputElement>('Search file contents');

const replaceField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Replace with' });

const dialog = () => screen.queryByRole('alertdialog');

// The project is a real folder with a real index, so a setup that fails partway closes it too.
const open = async (options: Options) => {
  const project = await finderProject(options.files ?? {});

  try {
    return await openIn(project, options);
  } catch (error) {
    await project.close();

    throw error;
  }
};

type Project = Awaited<ReturnType<typeof finderProject>>;

const openIn = async (project: Project, { editingOff = false }: Options) => {
  editorSettings.setState({ inApp: !editingOff });

  // As the app's shell runs shortcuts.
  const onKey = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
  };

  window.addEventListener('keydown', onKey);
  restoreAfterTest(() => window.removeEventListener('keydown', onKey));

  const view = await renderWebComponent(
    <EditorHostContext value={editorHost}>
      <HostedCodeFinder />
    </EditorHostContext>,
    { route: '/code', handleRequest: project.handleRequest },
  );

  await waitFor(() => expect(available().map(({ id }) => id)).toContain('search-code'));

  const { user } = view;

  // The whole search in one input event: typing into React Aria's Autocomplete crashes React here.
  // Done once that search has finished.
  const search = async (query: string) => {
    const field = searchField();

    act(() => field.focus());
    fireEvent.input(field, { target: { value: query } });
    await waitFor(() => {
      expect(searchField().value).toBe(query);
      expect(settled()).toBe(true);
    });
  };

  // Replace waits for what it would change to land, so Enter goes once the button is ready, as a
  // person would see it, rather than on rows or a count that may still be the last query's.
  const pressReplace = async () => {
    await waitFor(() =>
      expect(one<HTMLButtonElement>('.finder-prompt .button-primary').disabled).toBe(false),
    );
    await user.keyboard('{Enter}');
  };

  const confirm = async () => {
    await waitFor(() => expect(dialog()).not.toBeNull());

    const buttons = dialog()?.querySelectorAll('button') ?? [];
    const last = buttons[buttons.length - 1];

    if (!last) throw new Error('The dialog has no buttons.');

    await user.click(last);
  };

  // Replace in files, then the search and the replacement.
  const startReplace = async (query: string, replacement: string) => {
    await user.keyboard(mod('{Shift>}h{/Shift}'));
    await screen.findByRole('dialog', { name: 'Search code' });
    await search(query);
    await user.type(replaceField(), replacement);
  };

  // The finder goes on hearing back while the disk is read, as it would in the page.
  const outsideAct = <T,>(run: () => Promise<T>) => getConfig().asyncWrapper(run) as Promise<T>;

  return {
    ...view,
    ...project,
    onDisk: (path: string) => outsideAct(() => project.onDisk(path)),
    writeOnDisk: (path: string, text: string) => outsideAct(() => project.writeOnDisk(path, text)),
    close: () => outsideAct(project.close),
    search,
    pressReplace,
    confirm,
    startReplace,
  };
};

type Page = Awaited<ReturnType<typeof open>>;

const test = (name: string, run: (page: Page) => Promise<void>, options: Options = {}) =>
  it(name, async () => {
    const page = await open(options);

    try {
      await run(page);
    } finally {
      // Unmounted first, so reads still on their way are called off before the folder goes.
      page.unmount();
      await page.close();
    }
  });

test('Regex fills in capture groups', async ({ user, search, pressReplace, onDisk }) => {
  await user.keyboard(mod('{Shift>}h{/Shift}'));
  await user.click(await screen.findByRole('radio', { name: 'Regex' }));
  await search('name: (\\w+)');
  await user.type(replaceField(), 'who=$1');
  await rowsAre(['three.ts', '[-name: alice-]{+who=alice+}', '[-name: bob-]{+who=bob+}']);

  await pressReplace();
  await resultIs('Replaced 2 in 1 file.');
  expect(await onDisk('lib/three.ts')).toBe('who=alice\nwho=bob\n');
});

test('Several files ask once, and matches and files can be left out', async (page) => {
  const { user, startReplace, pressReplace, confirm, onDisk } = page;

  await startReplace('alpha', 'beta');
  await countIs('7 in 4 files');

  // A file out, which takes its match out of the count, and one match of another file.
  await user.click(screen.getByRole('button', { name: 'Replace in lib/three.test.ts' }));
  await user.click(screen.getByRole('button', { name: 'Replace at src/crlf.ts:1' }));
  await countIs('5 in 2 files');

  await pressReplace();
  await waitFor(() =>
    expect(
      screen
        .getByRole('heading', { name: 'Replace 5 matches in 2 files?' })
        .closest('[role="alertdialog"]'),
    ).not.toBeNull(),
  );

  // Cancelling changes nothing.
  await user.keyboard('{Escape}');
  await waitFor(() => expect(dialog()).toBeNull());
  expect(await onDisk('src/two.ts')).toBe(FILES['src/two.ts'] ?? '');

  // Back in the field, where the same key asks again.
  await waitFor(() => expect(document.activeElement).toBe(replaceField()));
  await pressReplace();
  await confirm();
  await resultIs('Replaced 5 in 2 files.');

  expect(await onDisk('src/two.ts')).toBe('export const beta = 3;\n');
  expect(await onDisk('src/one.ts')).toBe(
    'const beta = 1;\nconst beta = 2;\nconst betabet = beta;\n',
  );
  expect(await onDisk('src/crlf.ts')).toBe(FILES['src/crlf.ts'] ?? '');
  expect(await onDisk('lib/three.test.ts')).toBe(FILES['lib/three.test.ts'] ?? '');
  expect(await onDisk('ignored.ts')).toBe(FILES['ignored.ts'] ?? '');
});

test('A file changed since the search is named and the others still go', async (page) => {
  const { startReplace, pressReplace, confirm, onDisk, writeOnDisk } = page;

  await startReplace('alpha', 'beta');
  await countIs('7 in 4 files');

  // An agent gets there first, on the matched line.
  await writeOnDisk('src/two.ts', 'export const omega = 3;\n');

  await pressReplace();
  await confirm();
  await resultIs('Replaced 6 in 3 files. Skipped src/two.ts, which changed on disk.');

  expect(await onDisk('src/two.ts')).toBe('export const omega = 3;\n');
  expect(await onDisk('src/crlf.ts')).toBe('const beta = 4;\r\nconst other = 5;\r\n');
});

test('Undo fails only for a file changed since the replace', async (page) => {
  const { user, startReplace, pressReplace, confirm, onDisk, writeOnDisk } = page;

  await startReplace('alpha', 'beta');
  await countIs('7 in 4 files');
  await pressReplace();
  await confirm();
  await resultIs('Replaced 7 in 4 files.');

  await writeOnDisk('src/two.ts', 'export const omega = 3;\n');
  await user.click(screen.getByRole('button', { name: /^Undo/ }));
  await resultIs('Undid 6 in 3 files. Skipped src/two.ts, which changed on disk.');

  expect(await onDisk('src/two.ts')).toBe('export const omega = 3;\n');
  expect(await onDisk('src/one.ts')).toBe(FILES['src/one.ts'] ?? '');
  expect(await onDisk('src/crlf.ts')).toBe(FILES['src/crlf.ts'] ?? '');
});

test(
  'A long list replaces what it shows, says it stopped and goes on to the rest',
  async ({ startReplace, pressReplace, onDisk }) => {
    await startReplace('long', 'short');
    await countIs('500 in 1 file');
    await waitFor(() => expect(textOf('.finder-replace-result').join()).toContain('Stopped early'));
    await pressReplace();
    await resultIs('Replaced 500 in 1 file.');
    expect((await onDisk('long.txt')).startsWith('short 0\nshort 1\n')).toBe(true);
    expect((await onDisk('long.txt')).endsWith('long 599\n')).toBe(true);

    await countIs('100 in 1 file');
    await pressReplace();
    await resultIs('Replaced 100 in 1 file.');
    expect((await onDisk('long.txt')).includes('long ')).toBe(false);
  },
  {
    files: {
      'long.txt': Array.from({ length: 600 }, (_, index) => `long ${index}\n`).join(''),
    },
  },
);

test('A file too big to edit is named rather than touched', async (page) => {
  const { startReplace, pressReplace, confirm, onDisk, writeOnDisk, listed } = page;
  const big = `alpha\n${'y'.repeat(3 * 1024 * 1024)}\n`;

  await writeOnDisk('big.txt', big);
  await waitFor(async () => expect(await listed('big.txt')).toBe(true));

  await startReplace('alpha', 'beta');
  await waitFor(() => {
    expect(settled()).toBe(true);
    expect(textOf('.finder-name')).toContain('big.txt');
  });
  await pressReplace();
  await confirm();
  await resultIs('Replaced 7 in 4 files. Skipped big.txt, which is binary or over 2 MB.');
  expect(await onDisk('big.txt')).toBe(big);
});

test('Match case, whole word and paths narrow what it finds', async ({ user, startReplace }) => {
  await startReplace('alpha', 'beta');
  await countIs('7 in 4 files');

  await user.click(screen.getByRole('button', { name: 'Whole word' }));
  await countIs('6 in 4 files');

  await user.click(screen.getByRole('button', { name: 'Match case' }));
  await countIs('5 in 4 files');

  await user.type(screen.getByRole('textbox', { name: 'Only in these paths' }), 'src/**, !*two.ts');
  await countIs('3 in 2 files');
});

test(
  'With editing off, replace isn’t offered and find stays',
  async ({ user, search }) => {
    expect(available().map(({ id }) => id)).not.toContain('replace-code');

    await user.keyboard(mod('{Shift>}h{/Shift}'));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.keyboard(mod('k'));
    await screen.findByRole('dialog', { name: 'Search code' });
    await search('alice');
    expect(textOf('.finder-row .finder-text')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Replace with' })).toBeNull();
  },
  { editingOff: true },
);
