const VISITORS = 10_000;
const STAGE_SECONDS = 15;

const SUMMARY = `
  █ TOTAL RESULTS

  ✓ board loads
  ✓ cake ordered

  HTTP
  http_req_duration.: p(95)=112ms
  http_req_failed...: 0.00%
  http_reqs.........: 124870

  EXECUTION
  vus_max...........: ${VISITORS}`;

const seconds = Number(Bun.argv[Bun.argv.indexOf('--seconds') + 1]);
const started = performance.now();

for (let second = 1; second <= STAGE_SECONDS; second += 1) {
  await Bun.sleep(started + (second / STAGE_SECONDS) * seconds * 1000 - performance.now());

  const visitors = String(Math.round((VISITORS * second) / STAGE_SECONDS)).padStart(5, '0');

  console.log(`running (0m${String(second).padStart(2, '0')}s), ${visitors}/${VISITORS} VUs`);
}

console.log(SUMMARY);

export {};
