import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';

import { RowsPage } from './RowsPage';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

test('a row that runs and folds runs on Enter and a click, and folds on l and its right end', async () => {
  const ran: string[] = [];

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
                      id: 'portal',
                      start: <text>Portal</text>,
                      end: <text>Closed for testing</text>,
                      run: () => ran.push('portal'),
                      rows: [
                        {
                          id: 'blue',
                          start: <text>Blue end</text>,
                          run: () => ran.push('blue'),
                        },
                      ],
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

  await page.sees('l More');
  await page.enter();
  await page.click('Portal');
  expect(ran).toEqual(['portal', 'portal']);
  expect(await page.frame()).not.toContain('Blue end');

  await page.click('Closed for testing');
  await page.sees('Blue end');
  await page.press('l');
  await page.gone('Blue end');
  expect(ran).toEqual(['portal', 'portal']);
});
