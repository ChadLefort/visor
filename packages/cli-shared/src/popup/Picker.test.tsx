import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';

import { showPopup } from './page-popups';
import { Picker } from './Picker';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const CHAMBERS = Array.from({ length: 90 }, (_, index) => ({ label: `chamber ${index + 10}` }));

type Rows = readonly { label: string; detail?: string }[];

const openPicker = async (initial?: string, rows: Rows = CHAMBERS) => {
  const ran: string[] = [];

  const items = rows.map((row) => ({
    ...row,
    id: row.label,
    run: () => ran.push(row.label),
  }));

  const page = await openShell({
    definition: {
      sections: [],
      views: {
        tools: {
          render: (_view, { back }) => (
            <RowsPage
              name="test"
              groups={[
                {
                  id: 'test',
                  label: 'Test',
                  icon: '',
                  iconColor: 'text',
                  rows: [
                    {
                      id: 'open',
                      start: <text>Pick a chamber</text>,
                      run: () =>
                        showPopup(<Picker title="Chambers" {...{ items, initial }} empty="" />),
                    },
                  ],
                },
              ]}
              onBack={back}
            />
          ),
        },
      },
    },
    initialView: { name: 'tools' },
  });

  cleanups.push(page.leave);
  await page.sees('Pick a chamber');
  await page.enter();
  await page.sees('Chambers');

  return { ...page, ran };
};

test('the row that is lit when a long list opens is in view', async () => {
  const page = await openPicker('chamber 80');

  await page.sees('chamber 80');
});

test('a search from the end of a long list shows the match Enter takes', async () => {
  const page = await openPicker();

  await page.press('G');
  await page.sees('chamber 99');
  await page.searchFor('chamber');
  await page.sees('chamber 10');
  await page.enter();
  expect(page.ran).toEqual(['chamber 10']);
});

test('a long detail leaves the name of its row on screen, and a long name leaves its detail', async () => {
  const page = await openPicker(undefined, [
    { label: 'short name', detail: `Works on your files in /${'folder/'.repeat(20)}` },
    { label: `long name ${'and more '.repeat(20)}`, detail: '3 days ago' },
  ]);

  await page.sees('short name');
  await page.sees('Works on your files in');
  await page.sees('long name');
  await page.sees('3 days ago');
});
