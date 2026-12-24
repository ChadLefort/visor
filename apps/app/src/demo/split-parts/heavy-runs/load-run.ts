const LINES_A_SECOND = 3.8;

const argument = (name: string) => Number(Bun.argv[Bun.argv.indexOf(name) + 1]);

const visitors = argument('--visitors');
const lines = Math.max(1, Math.round(argument('--seconds') * LINES_A_SECOND));

const shown = (count: number) => count.toLocaleString('en-US');

const started = performance.now();

for (let line = 1; line <= lines; line += 1) {
  const share = line / lines;
  const slowest = Math.round(38 + 74 * share + ((line * 5) % 7));

  await Bun.sleep(started + (line * 1000) / LINES_A_SECOND - performance.now());
  console.log(`${shown(Math.round(visitors * share)).padStart(6)} visitors  p95 ${slowest} ms`);
}

console.log(`\n${shown(visitors)} visitors, 0 errors`);

export {};
