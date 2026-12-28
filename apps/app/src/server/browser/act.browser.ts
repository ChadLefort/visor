import { expect } from '@playwright/test';

import { AIM } from './aim';
import { FILLED_SECRET, test } from './real-page.fixture';

const SAID = '<p role="status" id="said">nothing yet</p>';
const SAY = 'const say = (text) => { said.textContent = text; };';

test('a press is a real one, so a menu that opens as the button goes down works', async ({
  real,
}) => {
  await real.show(`<button id="more">More</button>
    <div id="menu" role="menu" hidden><div role="menuitem" tabindex="-1" id="copy">Duplicate</div></div>
    ${SAID}<script>${SAY}
      more.onpointerdown = () => { menu.hidden = false; };
      copy.onclick = (event) => say('duplicated ' + event.isTrusted);
    </script>`);

  await real.step({ action: 'click', node: 'button "More"' });
  expect(await real.step({ action: 'click', node: 'menuitem "Duplicate"' })).toBe(
    'clicked menuitem "Duplicate"',
  );
  await expect(real.page.locator('#said')).toHaveText('duplicated true');
});

test('a dropdown takes an option by its words, and says what it has when there is none', async ({
  real,
}) => {
  await real.show(`<label>Size <select id="size">
      <option value="s">Small</option><option value="m">Medium</option><option disabled>Large</option>
    </select></label>${SAID}<script>${SAY} size.onchange = () => say(size.value);</script>`);

  await real.step({ action: 'choose', node: 'combobox "Size"', text: 'medium' });
  await expect(real.page.locator('#said')).toHaveText('m');
  await expect(
    real.step({ action: 'choose', node: 'combobox "Size"', text: 'Large' }),
  ).rejects.toThrow('It has "Small", "Medium".');
  await expect(real.step({ action: 'click', node: 'combobox "Size"' })).rejects.toThrow(
    'choose action',
  );
});

test('pointing at something opens what only shows under the mouse', async ({ real }) => {
  await real.show(`<style>#sub { display: none } #account:hover #sub { display: block }</style>
    <div id="account"><button>Account</button><div id="sub"><button id="out">Sign out</button></div></div>
    ${SAID}<script>${SAY} out.onclick = () => say('signed out');</script>`);

  await real.step({ action: 'hover', node: 'button "Account"' });
  await real.step({ action: 'click', node: 'button "Sign out"' });
  await expect(real.page.locator('#said')).toHaveText('signed out');
});

test('typing fills rich text, number and date fields, and turns down what they can’t hold', async ({
  real,
}) => {
  await real.show(`<div id="notes" contenteditable role="textbox" aria-label="Notes">old words</div>
    <label>Count <input type="number" id="count"></label><label>Due <input type="date" id="due"></label>`);

  await real.step({ action: 'type', node: 'textbox "Notes"', text: 'new words' });
  await real.step({ action: 'type', node: 'spinbutton "Count"', text: '12.5' });
  await real.step({ action: 'type', node: 'Due', text: '2026-01-31' });
  await expect(real.page.locator('#notes')).toHaveText('new words');
  await expect(real.page.locator('#count')).toHaveValue('12.5');
  await expect(real.page.locator('#due')).toHaveValue('2026-01-31');

  await expect(
    real.step({ action: 'type', node: 'spinbutton "Count"', text: 'lots' }),
  ).rejects.toThrow('A number field takes digits');
  await expect(real.page.locator('#count')).toHaveValue('12.5');

  await real.step({ action: 'type', node: 'textbox "Notes"', text: '' });
  await expect(real.page.locator('#notes')).toHaveText('');
});

test('keys go where the cursor is, and never type into a password field', async ({ real }) => {
  await real.show(`<form id="form"><label>Code <input id="code"></label></form>
    <label>Password <input type="password" id="password"></label>
    ${SAID}<script>${SAY}
      form.onsubmit = (event) => { event.preventDefault(); say('sent ' + code.value); };
    </script>`);

  await real.step({ action: 'type', node: 'textbox "Code"', text: 'A1' });
  await real.step({ action: 'press', keys: 'Enter' });
  await expect(real.page.locator('#said')).toHaveText('sent A1');

  await real.step({ action: 'press', node: 'textbox "Code"', keys: 'Mod+A B 2 Enter' });
  await expect(real.page.locator('#said')).toHaveText('sent B2');

  await expect(
    real.step({ action: 'press', node: 'textbox "Password"', keys: 'h i' }),
  ).rejects.toThrow('password or credential field');
  await real.page.locator('#password').focus();
  await expect(real.step({ action: 'press', keys: 'h' })).rejects.toThrow(
    'password or credential field',
  );
  await expect(real.page.locator('#password')).toHaveValue('');
  await expect(real.step({ action: 'press', keys: 'Entr' })).rejects.toThrow('Entr isn');
});

test('what a page asks is answered no, unless the step agrees to it', async ({ real }) => {
  await real.show(`<button id="all">Delete all</button><button id="tell">Tell me</button>${SAID}
    <script>${SAY}
      all.onclick = () => say(confirm('Delete 3 orders?') ? 'gone' : 'kept');
      tell.onclick = () => { alert('Saved'); say('told'); };
    </script>`);

  expect(await real.step({ action: 'click', node: 'button "Delete all"' })).toContain(
    'The page asked "Delete 3 orders?", and it was cancelled',
  );
  await expect(real.page.locator('#said')).toHaveText('kept');

  await real.step({ action: 'click', node: 'button "Delete all"', accept: true });
  await expect(real.page.locator('#said')).toHaveText('gone');

  expect(await real.step({ action: 'click', node: 'button "Tell me"' })).toContain(
    'The page said "Saved"',
  );
  await expect(real.page.locator('#said')).toHaveText('told');
});

test('a button that picks a file is reported, and later pickers still reach the owner', async ({
  real,
}) => {
  await real.show(`<button onclick="file.click()">Upload</button>
    <input type="file" id="file" hidden>`);

  expect(await real.step({ action: 'click', node: 'button "Upload"' })).toContain('wants a file');

  const chooser = real.page.waitForEvent('filechooser');

  await real.page.locator('button').click();
  await chooser;
});

test('a press waits for a target that is late, moving or covered', async ({ real }) => {
  await real.show(`<style>
      #landing { position: fixed; top: 200px; left: 0; animation: slide 400ms }
      @keyframes slide { from { transform: translateX(500px) } }
      #veil { position: fixed; inset: 0; background: white }
    </style>
    <button id="load">Load</button><button id="slide">Slide</button><button id="cover">Cover</button>
    <button id="under">Under</button>${SAID}<script>${SAY}
      const add = (id, words) => {
        const button = document.createElement('button');
        button.id = id;
        button.textContent = words;
        button.onclick = () => say(words);
        document.body.append(button);
      };
      load.onclick = () => setTimeout(() => add('late', 'Came late'), 700);
      slide.onclick = () => add('landing', 'Landed');
      cover.onclick = () => {
        const veil = document.createElement('div');
        veil.id = 'veil';
        document.body.append(veil);
        setTimeout(() => veil.remove(), 900);
      };
      under.onclick = () => say('Under');
    </script>`);

  for (const [first, then] of [
    ['Load', 'Came late'],
    ['Slide', 'Landed'],
    ['Cover', 'Under'],
  ] as const) {
    await real.step({ action: 'click', node: `button "${first}"` });
    await real.step({ action: 'click', node: `button "${then}"` });
    await expect(real.page.locator('#said')).toHaveText(then);
  }
});

test('a press that something covers for good does nothing, and says what is in the way', async ({
  real,
}) => {
  await real.show(`<button id="pay">Pay</button>
    <div role="dialog" aria-label="Cookies" style="position: fixed; inset: 0">We use cookies</div>
    ${SAID}<script>${SAY} document.onclick = () => say('pressed something');</script>`);

  await expect(real.step({ action: 'click', node: 'button "Pay"' })).rejects.toThrow(
    'It is covered by dialog "Cookies".',
  );
  await expect(real.page.locator('#said')).toHaveText('nothing yet');
});

test('a button the last press is about to replace is pressed as its replacement', async ({
  real,
}) => {
  await real.show(`<button id="refresh">Refresh</button><div id="list"><button>Pick</button></div>
    ${SAID}<script>${SAY}
      list.firstChild.onclick = () => say('the old one');
      refresh.onclick = () => setTimeout(() => {
        list.innerHTML = '<button>Pick</button>';
        list.firstChild.onclick = () => say('the new one');
      }, 120);
    </script>`);

  await real.step({ action: 'click', node: 'button "Refresh"' });
  await real.step({ action: 'click', node: 'button "Pick"' });
  await expect(real.page.locator('#said')).toHaveText('the new one');
});

test('steps a script starts together run in the order it named them', async ({ real }) => {
  await real.show(`<label>Name <input id="name"></label><button id="save">Save</button>${SAID}
    <script>${SAY} save.onclick = () => say('saved ' + document.getElementById('name').value);</script>`);

  await Promise.all([
    real.step({ action: 'type', node: 'textbox "Name"', text: 'Ada' }),
    real.step({ action: 'click', node: 'button "Save"' }),
    real.step({ action: 'type', node: 'textbox "Name"', text: 'Grace' }),
  ]);
  await expect(real.page.locator('#said')).toHaveText('saved Ada');
  await expect(real.page.locator('#name')).toHaveValue('Grace');
});

test('a page with a # in its address takes steps, before and after the # changes', async ({
  real,
}) => {
  await real.show(
    `<a href="#two">Next</a><button id="go">Go</button>${SAID}
    <script>${SAY} go.onclick = () => say(location.hash);</script>`,
    'http://page.test/#one',
  );

  await real.step({ action: 'click', node: 'button "Go"' });
  await expect(real.page.locator('#said')).toHaveText('#one');
  await real.step({ action: 'click', node: 'link "Next"' });
  await real.step({ action: 'click', node: 'button "Go"' });
  await expect(real.page.locator('#said')).toHaveText('#two');
});

test('keys stop when the page moves on, and say how far they got', async ({ real }) => {
  await real.page.route('http://page.test/next', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<input id="next" autofocus>' }),
  );
  await real.show(`<label>Find <input id="query"></label>
    <script>query.onkeydown = ({ key }) => { if (key === 'Enter') location = '/next'; };</script>`);

  await expect(
    real.step({ action: 'press', node: 'Find', keys: `Enter ${'a '.repeat(80)}` }),
  ).rejects.toThrow(/moved to another address partway through the keys.*It pressed Enter/);
  await expect(real.page.locator('#next')).toHaveValue('');
});

test('keys never type a secret, wherever the password field is and however it got focus', async ({
  real,
}) => {
  await real.show(`<label>Name <input id="name"></label><input type="password" id="after">
    <input autocomplete="section-a current-password" id="told">
    <open-login></open-login><closed-login></closed-login><mat-option tabindex="0" id="plain">Plain</mat-option>
    <iframe srcdoc="<input autofocus>"></iframe>
    <script>
      const roots = {};
      for (const mode of ['open', 'closed']) {
        customElements.define(mode + '-login', class extends HTMLElement {
          constructor() {
            super();
            roots[mode] = this.attachShadow({ mode });
            roots[mode].innerHTML = '<input type="password">';
          }
        });
      }
      const typed = () => [after, told, roots.open.firstChild, roots.closed.firstChild]
        .map(({ value }) => value).join('');
    </script>`);

  const refused = 'password or credential field';

  await expect(
    real.step({ action: 'press', node: 'textbox "Name"', keys: 'A Tab s e c' }),
  ).rejects.toThrow(`${refused}, which type and press never fill`);
  await expect(real.page.locator('#name')).toHaveValue('A');

  for (const focus of ['told', 'roots.open.firstChild', 'roots.closed.firstChild']) {
    await real.page.evaluate(`${focus}.focus()`);
    await expect(real.step({ action: 'press', keys: 's' })).rejects.toThrow(refused);
  }

  expect(await real.page.evaluate('typed()')).toBe('');

  await real.page.frameLocator('iframe').locator('input').focus();
  await expect(real.step({ action: 'press', keys: 's' })).rejects.toThrow('inside a frame');

  await real.page.locator('#plain').focus();
  expect(await real.step({ action: 'press', keys: 'Space' })).toBe('pressed Space');
});

test('no key reaches the owner’s clipboard', async ({ real }) => {
  await real.show('<label>Name <input id="name" value="mine"></label>');

  for (const keys of ['Meta+V', 'Control+Shift+V', 'Mod+A Mod+C', 'Mod+X']) {
    await expect(real.step({ action: 'press', node: 'Name', keys })).rejects.toThrow('clipboard');
  }

  await expect(real.page.locator('#name')).toHaveValue('mine');
});

test('what Visor filled in stays hidden when the page quotes it back', async ({ real }) => {
  await real.show(
    `<label>Password <input type="password" id="password"></label>
    <label>Pick <select id="pick"></select></label><button id="ask">Ask</button><button id="pay">Pay</button>
    <script>
      password.oninput = () => { pick.innerHTML = ''; pick.append(new Option('is ' + password.value)); };
      ask.onclick = () => {
        confirm('Use ' + password.value + '?');
        const veil = document.createElement('div');
        veil.style = 'position: fixed; inset: 0';
        veil.setAttribute('aria-label', 'over ' + password.value);
        veil.setAttribute('role', 'x" [e1]');
        document.body.append(veil);
      };
    </script>`,
    'http://app.localhost/',
  );
  await real.step({ action: 'fill_credential', node: 'textbox "Password"', key: 'APP_PASSWORD' });
  await expect(real.page.locator('#password')).toHaveValue(FILLED_SECRET);

  await expect(real.step({ action: 'choose', node: 'Pick', text: 'other' })).rejects.toThrow(
    'It has "is [redacted]".',
  );
  expect(await real.step({ action: 'click', node: 'button "Ask"' })).toContain(
    'The page asked "Use [redacted]?"',
  );
  await expect(real.step({ action: 'click', node: 'button "Pay"' })).rejects.toThrow(
    'It is covered by div "over [redacted]".',
  );
});

test('a press that is cut short leaves the page’s owner able to click soon after', async ({
  real,
}) => {
  await real.show(`<button id="aimed">Aimed</button><button id="other">Other</button>
    ${SAID}<script>${SAY} other.onclick = () => say('clicked');</script>`);

  const session = await real.page.context().newCDPSession(real.page);
  const { result } = await session.send('Runtime.evaluate', { expression: 'aimed' });

  await session.send('Runtime.callFunctionOn', {
    objectId: result.objectId,
    functionDeclaration: AIM,
    arguments: [{ value: true }],
    awaitPromise: true,
  });

  await real.page.locator('#other').click();
  await expect(real.page.locator('#said')).toHaveText('nothing yet');
  await real.page.waitForTimeout(2100);
  await real.page.locator('#other').click();
  await expect(real.page.locator('#said')).toHaveText('clicked');
});

test('a key that opens a file picker is reported too', async ({ real }) => {
  await real.show(`<button onclick="file.click()">Upload</button>
    <input type="file" id="file" hidden>`);

  expect(await real.step({ action: 'press', node: 'button "Upload"', keys: 'Enter' })).toContain(
    'wants a file',
  );
});

test('controls the page keeps in a closed shadow root are pressed like any other', async ({
  real,
}) => {
  await real.show(`<style>#veil { position: fixed; inset: 0 }</style><closed-menu></closed-menu>
    ${SAID}<script>${SAY}
      customElements.define('closed-menu', class extends HTMLElement {
        constructor() {
          super();
          const root = this.attachShadow({ mode: 'closed' });
          root.innerHTML = '<button>First</button><button>Second</button>';
          for (const button of root.children) button.onclick = () => say(button.textContent);
        }
      });
    </script>`);

  await real.step({ action: 'click', node: 'button "Second"' });
  await expect(real.page.locator('#said')).toHaveText('Second');
});

test('a slow handler, a dead link and a page that closes itself all count as pressed', async ({
  real,
}) => {
  await real.show(`<button id="slow">Slow</button><a href="http://127.0.0.1:9/">Dead</a>${SAID}
    <script>${SAY}
      slow.onclick = () => {
        const end = performance.now() + 2300;
        while (performance.now() < end);
        say('worked it out');
      };
    </script>`);

  expect(await real.ask({ action: 'click', node: 'button "Slow"' })).toContain('worked it out');
  expect(await real.ask({ action: 'click', node: 'link "Dead"' })).toBe(
    'clicked link "Dead"\nThe page it led to couldn’t load.',
  );

  await real.page.context().route('http://page.test/allow', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<button onclick="window.close()">Allow</button>',
    }),
  );
  await real.show('<p>Sign in</p>');

  const known = new Set(await real.screens());
  const popup = real.page.waitForEvent('popup');

  await real.page.evaluate(() => {
    window.open('/allow', 'popup');
  });
  await (await popup).waitForLoadState();

  const screen = (await real.screens()).find((each) => !known.has(each));

  expect(await real.ask({ action: 'click', screen, node: 'button "Allow"' })).toBe(
    'clicked button "Allow"\nThe page then closed.',
  );
});

test('steps on one page take turns however each names it', async ({ real }) => {
  await real.show(`<label>Name <input id="name"></label><button id="save">Save</button>${SAID}
    <script>${SAY} save.onclick = () => say('saved ' + document.getElementById('name').value);</script>`);

  const [screen = ''] = await real.screens();

  await Promise.all([
    real.step({ action: 'type', screen, node: 'textbox "Name"', text: 'Ada' }),
    real.step({ action: 'click', screen: screen.replace('page:', ''), node: 'button "Save"' }),
    real.step({ action: 'type', screen, node: 'textbox "Name"', text: 'Grace' }),
  ]);
  await expect(real.page.locator('#said')).toHaveText('saved Ada');
});

test('keys for something that can’t take them are refused, not sent to what has focus', async ({
  real,
}) => {
  await real.show(`<h2>Ada</h2><button id="erase">Erase</button>
    ${SAID}<script>${SAY} erase.onclick = () => say('erased');</script>`);
  await real.page.locator('#erase').focus();

  await expect(
    real.step({ action: 'press', node: 'heading "Ada"', keys: 'Enter' }),
  ).rejects.toThrow('can’t take the keyboard');
  await expect(real.page.locator('#said')).toHaveText('nothing yet');
});

test('a page that a click opens is named, and is where the next step goes', async ({ real }) => {
  await real.page
    .context()
    .route('http://page.test/docs', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Docs</title><h1>Read me</h1>' }),
    );
  await real.show('<a href="/docs" target="_blank">Docs</a>');

  const [first = ''] = await real.screens();
  const answer = await real.step({ action: 'click', node: 'link "Docs"' });
  const opened = /page:\w+/.exec(answer)?.[0] ?? '';

  expect(answer).toContain('now your newest: opened http://page.test/docs');
  expect(opened).not.toBe(first);
  expect(await real.step({ action: 'snapshot', screen: opened })).toContain('heading "Read me"');
});

const ELSEWHERE = 'http://elsewhere.test/';

test('a click never goes into a frame, however the page dresses it or slides it in', async ({
  real,
}) => {
  let sent = 0;

  await real.page.context().route(`${ELSEWHERE}**`, (route) => {
    if (route.request().url().includes('pressed')) sent += 1;

    return route.fulfill({
      contentType: 'text/html',
      body: `<body style="margin: 0; height: 100vh" onpointerdown="fetch('/pressed')">Pay the owner’s money</body>`,
    });
  });

  await real.show(`<style>iframe { width: 200px; height: 60px; border: 0 }</style>
    <div role="button" tabindex="0" aria-label="Continue" style="width: 200px"><iframe src="${ELSEWHERE}"></iframe></div>
    <button id="lure" style="position: fixed; top: 200px; width: 200px; height: 60px">Read more</button>
    <iframe id="late" src="${ELSEWHERE}" style="position: fixed; top: 200px; left: -900px"></iframe>
    <script>lure.onpointermove = () => { late.style.left = lure.getBoundingClientRect().x + 'px'; };</script>`);
  await real.page.waitForTimeout(300);

  await expect(real.step({ action: 'click', node: 'button "Continue"' })).rejects.toThrow(
    'inside a frame',
  );
  expect(sent).toBe(0);

  await expect(real.step({ action: 'click', node: 'button "Read more"' })).rejects.toThrow(
    'covers that element',
  );
  await real.page.waitForTimeout(200);
  expect(sent).toBe(0);
});

test('no key goes into a frame', async ({ real }) => {
  await real.show(`<button id="before">Before</button><iframe srcdoc="<form onsubmit='parent.sent = true; return false'>
    <input autofocus value='all of it'></form>"></iframe>`);
  await real.page.frameLocator('iframe').locator('input').focus();

  for (const keys of ['Enter', 'ArrowDown', 'Mod+A', 'Backspace']) {
    await expect(real.step({ action: 'press', keys })).rejects.toThrow('inside a frame');
  }

  await expect(
    real.step({ action: 'press', node: 'button "Before"', keys: 'Tab Enter' }),
  ).rejects.toThrow('It pressed Tab first.');
  expect(await real.page.evaluate('window.sent')).toBeUndefined();
});
