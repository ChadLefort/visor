import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { RowsPage } from '@visor/cli-shared/page/RowsPage';

import { showPopup } from './page-popups';
import { Picker } from './Picker';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const openPicker = async (initial?: string) => {
  const ran: string[] = [];

  const items = Array.from({ length: 90 }, (_, index) => `chamber ${index + 10}`).map((label) => ({
    id: label,
    label,
    run: () => ran.push(label),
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
