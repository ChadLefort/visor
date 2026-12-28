export const INLINE_USAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Tests this week</title>
<style>
:root{color-scheme:light dark;--line:light-dark(#d5dae1,#333a46);--quiet:light-dark(#5c6675,#9aa3b2);--bar:light-dark(#0f8f78,#4ec9b0)}
body{margin:0;padding:16px 18px 18px;background:light-dark(#fff,#1d2128);color:light-dark(#1c2127,#e6e9ef);font:14px/1.45 system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
h1{flex:1;margin:0;font-size:16px}
button{padding:5px 12px;border:1px solid var(--line);border-radius:99px;background:none;color:var(--quiet);font:inherit;cursor:pointer}
button[aria-pressed=true]{border-color:var(--bar);color:var(--bar)}
ol{display:grid;gap:8px;margin:0;padding:0;list-style:none}
li{display:grid;grid-template-columns:84px 1fr 28px;gap:10px;align-items:center}
i{display:block;height:14px;border-radius:4px;background:var(--bar);transition:width .3s}
b{text-align:right}
</style>
</head>
<body>
<header><h1>Tests per chamber</h1><button aria-pressed="true">This week</button><button aria-pressed="false">Last week</button></header>
<ol></ol>
<script>
const weeks = [
  { 'Chamber 01': 12, 'Chamber 04': 19, 'Chamber 07': 7, 'Chamber 09': 2 },
  { 'Chamber 01': 9, 'Chamber 04': 11, 'Chamber 07': 14, 'Chamber 09': 16, 'Chamber 11': 5 },
];
const buttons = [...document.querySelectorAll('button')];
const show = (week) => {
  buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === week)));
  document.querySelector('ol').innerHTML = Object.entries(weeks[week])
    .map(([name, tests]) => '<li><span>' + name + '</span><i style="width:' + tests * 5 + '%"></i><b>' + tests + '</b></li>')
    .join('');
};
buttons.forEach((button, index) => button.addEventListener('click', () => show(index)));
show(0);
</script>
</body>
</html>`;
