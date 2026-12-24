const TESTS = 640;
const LINES_A_SECOND = 14;
const COUNT_EVERY = 6;

const BROWSERS = ['chrome', 'webkit', 'firefox', 'iphone', 'pixel'];

const PAGES = [
  'board opens',
  'sign in',
  'cube prices',
  'cake countdown',
  'portal map',
  'turret count',
  'lobby screen',
];

const seconds = Number(Bun.argv[Bun.argv.indexOf('--seconds') + 1]);
const lines = Math.max(1, Math.round(seconds * LINES_A_SECOND));

const started = performance.now();

for (let line = 0; line < lines; line += 1) {
  const browser = BROWSERS[line % BROWSERS.length] ?? '';
  const page = PAGES[line % PAGES.length] ?? '';
  const took = (0.6 + ((line * 7) % 23) / 10).toFixed(1);

  console.log(`✓ ${browser.padEnd(9)}${page.padEnd(15)}${took}s`);

  if (line % COUNT_EVERY === COUNT_EVERY - 1) {
    console.log(`  ${Math.round((TESTS * (line + 1)) / lines)} of ${TESTS}`);
  }

  await Bun.sleep(started + ((line + 1) * 1000) / LINES_A_SECOND - performance.now());
}

console.log(`\n${TESTS} passed (38m)`);

export {};
