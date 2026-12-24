const TESTS = 640;
const WORKERS = 8;
const LINES_A_SECOND = 14;

const PROJECTS = ['chromium', 'webkit', 'firefox', 'iphone', 'pixel'];
const TITLES = ['board', 'login', 'cubes', 'cake', 'map', 'doors', 'lobby'];

const seconds = Number(Bun.argv[Bun.argv.indexOf('--seconds') + 1]);
const lines = Math.max(1, Math.round(seconds * LINES_A_SECOND));
const started = performance.now();

console.log(`\nRunning ${TESTS} tests using ${WORKERS} workers\n`);

for (let line = 1; line <= lines; line += 1) {
  await Bun.sleep(started + (line * 1000) / LINES_A_SECOND - performance.now());

  const index = String(Math.round((TESTS * line) / lines)).padStart(3);
  const project = PROJECTS[line % PROJECTS.length] ?? '';
  const title = TITLES[line % TITLES.length] ?? '';
  const took = (15 + ((line * 71) % 271) / 10).toFixed(1);

  console.log(`  ✓ ${index} [${project}] › ${title} (${took}s)`);
}

console.log(`\n  ${TESTS} passed (38.0m)`);

export {};
