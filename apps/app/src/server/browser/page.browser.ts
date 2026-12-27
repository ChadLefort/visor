import { expect } from '@playwright/test';

import { test } from './real-page.fixture';

const orders = (count: number) =>
  Array.from(
    { length: count },
    (_unused, index) => `<tr><td>Order ${1000 + index}</td><td>Customer ${index}</td>
      <td><button onclick="opened.textContent = 'Opened ${1000 + index}'">Open</button></td></tr>`,
  ).join('');

const ORDERS = `<title>Orders</title><h1>Orders</h1><label>Search <input></label>
  <button id="remove">Remove</button><p role="status" id="opened">None open</p>
  <table><thead><tr><th>Order</th><th>Customer</th><th>Actions</th></tr></thead>
  <tbody>${orders(150)}</tbody></table>
  <script>
    remove.onclick = () => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-label', 'Remove order');
      dialog.innerHTML = '<p>Are you sure?</p><button>Yes, remove</button>';
      document.body.append(dialog);
    };
  </script>`;

test('a long table is read whole, a line for each row', async ({ real }) => {
  await real.show(ORDERS);

  const shown = await real.ask({ action: 'snapshot' });

  expect(shown).toContain('http://page.test/ "Orders"');
  expect(shown).toContain('150 rows, each with button "Open"');
  expect(shown).toContain('| Order 1149 | Customer 149');
  expect(shown.length).toBeLessThan(8000);

  const found = await real.ask({ action: 'snapshot', find: 'order 1149' });

  expect(found).toContain('| Order 1149 | Customer 149');
  expect(found).not.toContain('Order 1148');
});

test('text typed into a field doesn’t hide the same words elsewhere on the page', async ({
  real,
}) => {
  await real.show(ORDERS);
  await real.step({ action: 'type', node: 'textbox "Search"', text: '1010' });
  await real.step({ action: 'click', node: 'button "Open" in row "Order 1010"' });
  await expect(real.page.locator('#opened')).toHaveText('Opened 1010');
});

test('a dialog at the end of a long page is read first, and named by the press that opened it', async ({
  real,
}) => {
  await real.show(ORDERS);
  await real.step({ action: 'snapshot' });

  const pressed = await real.ask({ action: 'click', node: 'button "Remove"' });

  expect(pressed.startsWith('clicked button "Remove"')).toBe(true);
  expect(pressed).toContain('- dialog "Remove order"');
  expect(pressed).toContain('button "Yes, remove"');
  expect(pressed).not.toContain('Order 1000');

  const [, first] = (await real.ask({ action: 'snapshot' })).split('\n');

  expect(first).toContain('dialog "Remove order"');
});

test('a script gets one line for a press, and what changed only when it asks', async ({ real }) => {
  await real.show(ORDERS);
  await real.step({ action: 'snapshot' });
  expect(await real.step({ action: 'click', node: 'button "Remove"' })).toBe(
    'clicked button "Remove"',
  );
  expect(await real.step({ action: 'snapshot', changes: true })).toContain(
    '- dialog "Remove order"',
  );
});

test('results that come after typing are there when the page is read next', async ({ real }) => {
  await real.show(`<label>Find <input type="search" id="query"></label><ul id="results"></ul>
    <script>
      let timer;
      query.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(() => { results.innerHTML = '<li>Found ' + query.value + '</li>'; }, 300);
      };
    </script>`);
  await real.step({ action: 'type', node: 'searchbox "Find"', text: 'ada' });
  expect(await real.step({ action: 'snapshot' })).toContain('Found ada');
});

test('a press that leaves for another page says where it went', async ({ real }) => {
  await real.page.route('http://page.test/next', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Next</title><h1>Arrived</h1>' }),
  );
  await real.show('<title>First</title><a href="/next">Next</a>');

  const pressed = await real.ask({ action: 'click', node: 'link "Next"' });

  expect(pressed).toContain('Now at http://page.test/next "Next"');
  expect(pressed).toContain('heading "Arrived"');
});

test('leaving a page with unsaved changes takes a yes from a press, and none from navigate', async ({
  real,
}) => {
  const goes = (path: string) =>
    real.page.route(`http://page.test${path}`, (route) =>
      route.fulfill({ contentType: 'text/html', body: `<title>${path}</title>` }),
    );

  await goes('/next');
  await goes('/other');
  await real.show(`<label>Note <input id="note"></label><a href="/next">Next</a>
    <script>note.oninput = () => { onbeforeunload = (event) => event.preventDefault(); };</script>`);
  await real.step({ action: 'click', node: 'textbox "Note"' });
  await real.step({ action: 'type', node: 'textbox "Note"', text: 'draft' });

  expect(await real.step({ action: 'click', node: 'link "Next"' })).toContain(
    'The page has changes it hasn’t saved and asked whether to leave, and it was cancelled',
  );
  expect(await real.step({ action: 'snapshot' })).toContain('link "Next"');
  expect(await real.step({ action: 'navigate', url: 'http://page.test/other' })).toBe(
    'loaded http://page.test/other',
  );
});

test('a picture shows the visible part, or one element however far down it is', async ({
  real,
}) => {
  await real.show(`<style>body { margin: 0; height: 4000px }</style>
    <button style="position: absolute; top: 3000px; left: 40px; width: 200px; height: 50px">Buy</button>`);

  const view = real.page.viewportSize();
  const whole = await real.picture({ action: 'screenshot' });

  expect(whole).toMatchObject({ width: view?.width, height: view?.height });
  expect(whole.text).toContain("of the page's 4000 pixels");
  expect(await real.picture({ action: 'screenshot', node: 'button "Buy"' })).toMatchObject({
    width: 216,
    height: 66,
  });
});

test('changes are told since the last snapshot, whatever a press reported in between', async ({
  real,
}) => {
  await real.show(ORDERS);
  await real.ask({ action: 'snapshot' });
  await real.ask({ action: 'click', node: 'button "Remove"' });
  expect(await real.ask({ action: 'snapshot', changes: true })).toContain(
    '- dialog "Remove order"',
  );
});

test('what a key brings a moment later is there when the page is read next', async ({ real }) => {
  await real.show(`<button id="first">First</button><p id="count">0</p><p id="help"></p>
    <script>
      first.onclick = () => { count.textContent = '1'; };
      onkeydown = () => setTimeout(() => { help.textContent = 'All shortcuts'; }, 330);
    </script>`);
  await real.step({ action: 'click', node: 'button "First"' });
  await real.step({ action: 'press', keys: '?' });
  expect(await real.step({ action: 'snapshot' })).toContain('All shortcuts');
});

test('an element that takes no room is refused as a picture', async ({ real }) => {
  await real.show(`<button style="position: fixed; left: 5000px">Away</button>`);
  await expect(real.picture({ action: 'screenshot', node: 'button "Away"' })).rejects.toThrow(
    'stays outside the window',
  );
});
