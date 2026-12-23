const MONTHS = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];
const USAGE = [18.4, 21.2, 20.1, 24.8, 27.5, 26.9, 31.4, 35.2, 33.8, 39.6, 43.1, 48.2];
const LIMIT = 60;

const W = 320;
const H = 168;
const PAD = { l: 30, r: 10, t: 12, b: 24 };
const x = (i: number) => PAD.l + (i / (USAGE.length - 1)) * (W - PAD.l - PAD.r);
const y = (v: number) => PAD.t + (1 - v / LIMIT) * (H - PAD.t - PAD.b);

const grid = () =>
  [0, 20, 40, 60]
    .map(
      (v) =>
        `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${PAD.l - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${v}k</text>`,
    )
    .join('');

const months = () =>
  MONTHS.map((m, i) =>
    i % 2 ? '' : `<text x="${x(i)}" y="${H - 6}" class="tick" text-anchor="middle">${m}</text>`,
  ).join('');

const bars = () => {
  const bw = ((W - PAD.l - PAD.r) / USAGE.length) * 0.62;

  return `<svg viewBox="0 0 ${W} ${H}">${grid()}${USAGE.map(
    (v, i) =>
      `<rect x="${x(i) - bw / 2}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="3" class="bar" data-tip="${MONTHS[i]}: ${v}k tests"/>`,
  ).join('')}${months()}</svg>`;
};

const area = () => {
  const line = USAGE.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(
    ' ',
  );

  return `<svg viewBox="0 0 ${W} ${H}">${grid()}
    <path d="${line} L${x(USAGE.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z" class="area"/>
    <path d="${line}" class="line"/>
    <line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(50)}" y2="${y(50)}" class="goal"/><text x="${W - PAD.r}" y="${y(50) - 5}" class="goal-label" text-anchor="end">Incinerator capacity: 50k</text>
    ${USAGE.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="${i === USAGE.length - 1 ? 5 : 9}" class="${i === USAGE.length - 1 ? 'end' : 'hit'}" data-tip="${MONTHS[i]}: ${v}k tests"/>`).join('')}
    ${months()}</svg>`;
};

const spark = () => {
  const sx = (i: number) => (i / (USAGE.length - 1)) * 280;
  const sy = (v: number) => 46 - (v / LIMIT) * 42;

  return `<svg viewBox="0 0 280 50" class="spark"><path d="${USAGE.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)} ${sy(v).toFixed(1)}`).join(' ')}" class="line"/><circle cx="${sx(USAGE.length - 1)}" cy="${sy(USAGE.at(-1) ?? 0)}" r="4" class="end"/></svg>`;
};

const tiles = () => `<div class="tiles">
  <div class="tile" data-tip="November so far"><span>This month</span><b>48.2k</b><em class="up">+12% vs Oct</em></div>
  <div class="tile" data-tip="Plan limit is 60k tests a month"><span>Of your plan</span><b>80%</b><em class="warn">order more cubes</em></div>
  <div class="tile wide" data-tip="12 months of tests"><span>12 months</span>${spark()}</div>
  <div class="tile wide" data-tip="Quarter to date"><span>Cubes lost this quarter</span><b>0</b><em class="up">a new record</em></div>
</div>`;

export const USAGE_TAKES = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test chamber usage: three takes</title>
<style>
  :root { --bg: #16191e; --card: #1f242b; --line: #2d333b; --text: #e6e9ee; --muted: #9aa4b1; --teal: #4ec9b0; --blue: #569cd6; --yellow: #dcdcaa; --pick: #4ec9b0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 system-ui, -apple-system, sans-serif; }
  main { max-width: 1120px; margin: 0 auto; padding: 36px 28px 48px; }
  header { display: flex; align-items: end; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 22px; }
  .kicker { color: var(--teal); font-weight: 600; font-size: 13px; letter-spacing: .04em; }
  h1 { margin: 4px 0 4px; font-size: 32px; line-height: 1.1; }
  .lede { margin: 0; color: var(--muted); }
  .toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  .toggle button { background: transparent; color: var(--muted); border: 0; padding: 8px 14px; font: 600 13px system-ui; cursor: pointer; }
  .toggle button.on { background: var(--teal); color: #10261f; }
  .takes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; transition: all .35s ease; }
  .phone .takes { grid-template-columns: 360px; justify-content: center; padding: 14px; border: 2px solid #3a404a; border-radius: 36px; width: 392px; margin: 0 auto; gap: 12px; }
  .phone .take { width: 360px; }
  .take { background: color-mix(in srgb, var(--card) 94%, transparent); border: 1px solid var(--line); border-radius: 14px; padding: 16px 16px 12px; position: relative; transition: border-color .2s, transform .2s; }
  .take:hover { border-color: var(--teal); transform: translateY(-2px); }
  .take.pick { border-color: var(--pick); box-shadow: 0 0 0 1px var(--pick), 0 10px 40px rgba(78,201,176,.15); }
  .take h2 { margin: 0; font-size: 15px; display: flex; gap: 8px; align-items: center; }
  .take h2 i { font-style: normal; width: 24px; height: 24px; border-radius: 7px; display: grid; place-items: center; background: #2a3038; color: var(--text); font-size: 13px; }
  .take.pick h2 i { background: var(--teal); color: #10261f; }
  .take p { margin: 4px 0 10px; color: var(--muted); font-size: 13px; }
  .badge { position: absolute; top: 14px; right: 14px; font-size: 11px; font-weight: 700; color: #10261f; background: var(--teal); border-radius: 20px; padding: 2px 8px; }
  svg { width: 100%; height: auto; display: block; }
  .grid { stroke: #2b3139; } .tick { fill: var(--muted); font-size: 10px; }
  .bar { fill: var(--blue); transition: fill .15s; } .bar:hover { fill: #7fb4e6; }
  .line { fill: none; stroke: var(--teal); stroke-width: 2.5; stroke-linejoin: round; }
  .area { fill: var(--teal); fill-opacity: .16; }
  .goal { stroke: var(--yellow); stroke-dasharray: 5 4; stroke-width: 1.5; } .goal-label { fill: var(--yellow); font-size: 10px; }
  .hit { fill: transparent; } .hit:hover { fill: rgba(78,201,176,.25); }
  .end { fill: var(--teal); stroke: var(--bg); stroke-width: 2; }
  .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .tile { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; background: #1a1e24; }
  .tile.wide { grid-column: 1 / -1; }
  .tile span { display: block; color: var(--muted); font-size: 12px; }
  .tile b { display: block; font-size: 26px; line-height: 1.15; }
  .tile em { font-style: normal; font-size: 12px; } .up { color: var(--teal); } .warn { color: var(--yellow); }
  .spark { margin-top: 4px; }
  #tip { position: fixed; pointer-events: none; background: #0f1215; border: 1px solid var(--line); color: var(--text); font-size: 12px; padding: 5px 8px; border-radius: 6px; opacity: 0; transition: opacity .12s; white-space: nowrap; }
</style>
</head>
<body>
<main id="main">
  <header>
    <div>
      <div class="kicker">Billing page · tests chart</div>
      <h1>Test chamber usage: three takes</h1>
      <p class="lede">Twelve months of tests against the 60k plan. Hover a point; switch to Phone to see them at phone width. No cubes were harmed.</p>
    </div>
    <div class="toggle" role="group" aria-label="Width"><button class="on" data-w="desktop">Desktop</button><button data-w="phone">Phone</button></div>
  </header>
  <section class="takes">
    <article class="take"><h2><i>A</i>Bars</h2><p>Easy to compare months.</p>${bars()}</article>
    <article class="take pick"><span class="badge">Visor’s pick</span><h2><i>B</i>Area + goal line</h2><p>The trend and the incinerator at a glance.</p>${area()}</article>
    <article class="take"><h2><i>C</i>Stat tiles</h2><p>The numbers first.</p>${tiles()}</article>
  </section>
</main>
<div id="tip"></div>
<script>
  const tip = document.getElementById('tip');
  document.addEventListener('mousemove', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t) { tip.style.opacity = 0; return; }
    tip.textContent = t.dataset.tip; tip.style.opacity = 1;
    // Kept inside the page: near the right edge it opens to the cursor's left.
    const w = tip.offsetWidth;
    tip.style.left = (e.clientX + 12 + w > innerWidth - 8 ? e.clientX - 12 - w : e.clientX + 12) + 'px';
    tip.style.top = e.clientY - 30 + 'px';
  });
  document.querySelectorAll('.toggle button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.toggle button').forEach((o) => o.classList.toggle('on', o === b));
    document.getElementById('main').classList.toggle('phone', b.dataset.w === 'phone');
  }));
</script>
</body>
</html>`;

export const BILLING = `<style>
main{display:block;place-items:normal;padding:36px 20px 56px}
.billing{max-width:960px;margin:0 auto}
.billing h1{font-size:30px;margin:0 0 4px}
.billing .sub{margin:0 0 24px;color:#57606a}
.usage{display:grid;grid-template-columns:2fr 1fr;gap:20px}
.card{padding:20px 22px;background:#fff;border:1px solid #e1e4e8;border-radius:12px;box-shadow:0 8px 24px #0f172a14}
.card h2{margin:0 0 4px;font-size:17px}
.card p{margin:0 0 12px;font-size:14px;color:#57606a}
.card svg{width:100%;height:auto;display:block}
.grid{stroke:#eaeef2}.tick{fill:#6e7781;font-size:10px}
.area{fill:#0f9f86;fill-opacity:.14}.line{fill:none;stroke:#0f9f86;stroke-width:2.5;stroke-linejoin:round}
.goal{stroke:#bf8700;stroke-dasharray:5 4;stroke-width:1.5}.goal-label{fill:#9a6700;font-size:10px}
.hit{fill:transparent}.end{fill:#0f9f86;stroke:#fff;stroke-width:2}
.stats{display:grid;gap:20px;align-content:start}
.stat span{display:block;font-size:13px;color:#57606a}.stat b{display:block;font-size:34px;line-height:1.15}
.stat em{font-style:normal;font-size:13px}.up{color:#1a7f37}.warn{color:#9a6700}
@media (max-width:720px){.usage{grid-template-columns:1fr}.stats{grid-template-columns:1fr 1fr}}
</style>
<div class="billing"><h1>Billing</h1><p class="sub">Team plan · 60k tests a month</p>
<div class="usage"><section class="card" id="usage-chart"><h2>Usage</h2><p>Tests run over the last twelve months</p>${area()}</section>
<div class="stats"><section class="card stat"><span>This month</span><b>48.2k</b><em class="up">+12% vs Oct</em></section><section class="card stat"><span>Of your plan</span><b>80%</b><em class="warn">order more cubes</em></section><section class="card stat"><span>Cubes lost this quarter</span><b>0</b><em class="up">a new record</em></section></div></div></div>`;
