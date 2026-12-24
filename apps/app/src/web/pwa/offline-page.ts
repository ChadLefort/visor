import { createHash } from 'node:crypto';

import { autoTheme, onAccent, readablePalette } from '@visor/shared/appearance/themes';
import type { Scheme } from '@visor/shared/appearance/themes';
import { MAX_INSTANCE_NAME, MAX_INSTANCES, RECOVERY_KEY } from '@visor/shared/link/instances';
import { APP_ICON } from '@visor/shared/navigation/web-shell';
import { storedStateScript } from '@visor/ui/state/persisted';
import { SYSTEM_LIGHT } from '@visor/ui/themes/system-scheme';

import { safePage } from './offline-resume';

const script = String.raw`(() => {
  const safePage = ${safePage};
  const kept = ${storedStateScript(RECOVERY_KEY)};
  const saved = kept?.instances;
  const resume = kept?.resume;
  const entries = [];
  const origins = new Set();
  for (const item of Array.isArray(saved) ? saved.slice(0, ${MAX_INSTANCES + 1}) : []) {
    try {
      if (!item || typeof item.name !== 'string' || !item.name || [...item.name].length > ${MAX_INSTANCE_NAME}) continue;
      const url = new URL(item.url);
      if (url.origin !== item.url || url.username || url.password || origins.has(url.origin)) continue;
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && location.protocol === 'http:')) continue;
      origins.add(url.origin);
      entries.push({ name: item.name, url: url.origin });
    } catch {}
  }
  const own = entries.find(item => item.url === location.origin);
  document.getElementById('instance-name').textContent = own?.name || location.host;
  const retry = document.getElementById('retry');
  const home = ['/', '/chat', '/offline.html'].includes(location.pathname) && !location.search;
  retry.href = home ? safePage(resume?.page) : location.pathname + location.search;
  const list = document.getElementById('instances');
  const probes = [];
  for (const item of entries.filter(item => item.url !== location.origin)) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    const status = document.createElement('span');
    const last = resume?.instance?.url === item.url;
    const target = item.url + (last ? safePage(resume.instance.page) : '/');
    link.textContent = item.name + (last ? ' (last viewed)' : '');
    link.referrerPolicy = 'no-referrer';
    link.setAttribute('aria-disabled', 'true');
    status.setAttribute('role', 'status');
    row.append(link, status);
    list.append(row);
    let generation = 0;
    probes.push(() => {
      const current = ++generation;
      const image = new Image();
      link.removeAttribute('href');
      link.setAttribute('aria-disabled', 'true');
      status.textContent = 'Checking…';
      const finish = online => {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        image.removeAttribute('src');
        if (generation !== current) return;
        status.textContent = online ? 'Reachable' : 'Not reachable from this device';
        if (online) { link.href = target; link.removeAttribute('aria-disabled'); }
      };
      const timer = setTimeout(() => finish(false), 5000);
      image.onload = () => finish(true);
      image.onerror = () => finish(false);
      image.referrerPolicy = 'no-referrer';
      image.src = item.url + ${JSON.stringify(`${APP_ICON}?recovery=`)} + Date.now();
    });
  }
  document.getElementById('other-instances').hidden = probes.length === 0;
  document.getElementById('no-instances').hidden = probes.length > 0;
  const check = () => probes.forEach(probe => probe());
  document.getElementById('check').addEventListener('click', check);
  window.addEventListener('online', check);
  check();
})();`;

const hash = createHash('sha256').update(script).digest('base64');

const colors = (scheme: Scheme) => {
  const palette = readablePalette(autoTheme(scheme));

  return `:root{--bg:${palette.bg};--text:${palette.text};--muted:${palette.muted};--dim:${palette.dim};--accent:${palette.accent};--on-accent:${onAccent(palette)};--focus:${palette.blue};--border:${palette.borderSubtle};color-scheme:${scheme}}`;
};

export const offlineCsp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src https: http:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

export const offlineHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="referrer" content="no-referrer"><title>Visor: instance offline</title>
<style>${colors('dark')}@media ${SYSTEM_LIGHT}{${colors('light')}}*{box-sizing:border-box}html{background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,sans-serif}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:max(env(safe-area-inset-top),24px) max(env(safe-area-inset-right),24px) max(env(safe-area-inset-bottom),24px) max(env(safe-area-inset-left),24px)}main{display:grid;gap:20px;width:min(100%,30rem)}.copy{display:grid;gap:12px}h1{margin:0;font-size:1.75rem;font-weight:500;line-height:1.2;letter-spacing:-.02em;text-wrap:balance}h2{margin:0;color:var(--muted);font-size:.875rem;font-weight:500}p{margin:0;color:var(--muted)}.actions{display:flex;flex-wrap:wrap;gap:12px}#retry{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border-radius:8px;background:var(--accent);color:var(--on-accent);font-size:.875rem;font-weight:600;text-decoration:none}#other-instances:not([hidden]){display:grid;gap:12px;margin-top:4px;padding-top:20px;border-top:1px solid var(--border)}[hidden]{display:none}ul{display:grid;margin:0;padding:0;list-style:none}li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px;min-height:44px;padding:8px 0;border-bottom:1px solid var(--border)}li a{color:var(--text);font-weight:500;text-decoration:none}li a:hover:not([aria-disabled]){color:var(--accent)}li a[aria-disabled]{color:var(--muted)}li span{color:var(--dim);font-size:.875rem}#check{justify-self:start;min-height:44px;padding:0;border:0;background:none;color:var(--accent);font:500 .875rem/1.5 inherit;cursor:pointer}a:focus-visible,button:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:4px}@media (max-width:760px){#retry{width:100%}}</style></head>
<body><main><div class="copy"><h1><span id="instance-name">This instance</span> is not responding</h1>
<p>The server may be offline, asleep or unreachable from this network. Make sure its backend is running, then try again.</p>
<p>This page has no saved tickets or offline work queue. It cannot confirm whether an action completed. Reconnect and check the current state before trying again.</p></div>
<div class="actions"><a id="retry" href="">Retry this instance</a></div>
<section id="other-instances" hidden><h2>Open another instance</h2><p>Your conversation stays on its original server. Another instance may ask you to sign in.</p><ul id="instances"></ul><button id="check" type="button">Check instances again</button></section>
<p id="no-instances">No other instances are saved on this device. You can open another instance using its usual address.</p>
<noscript><p>Enable JavaScript to see your saved instances.</p></noscript>
</main><script>${script}</script></body></html>`;
