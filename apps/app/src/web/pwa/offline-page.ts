import { createHash } from 'node:crypto';

import { DEFAULT_APPEARANCE, resolveTheme } from '@visor/shared/appearance/themes';
import { MAX_INSTANCE_NAME, MAX_INSTANCES, RECOVERY_KEY } from '@visor/shared/link/instances';
import { APP_ICON } from '@visor/shared/navigation/web-shell';
import { storedStateScript } from '@visor/ui/state/persisted';

/**
 * The offline page's copy of the app's `resumePage`, since it runs without the app. It may refuse
 * more than that, never less, which its test holds it to.
 */
export const safePage = String.raw`value => {
    try {
      if (typeof value !== 'string' || value.length >= 4096 || !value.startsWith('/') || value.startsWith('//') || /[\\\p{Cc}]/u.test(value)) return '/';
      const url = new URL(value, location.origin);
      if (url.origin !== location.origin || !/^\/[\w/-]*$/.test(url.pathname) || /^\/(api|auth)(\/|$)/.test(url.pathname)) return '/';
      return url.pathname + url.search;
    } catch { return '/'; }
  }`;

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
const palette = resolveTheme(DEFAULT_APPEARANCE).palette;

export const offlineCsp = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src https: http:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

export const offlineHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Visor: instance offline</title>
<style>:root{--bg:${palette.bg};--text:${palette.text};--muted:${palette.muted};--accent:${palette.blue};--border:${palette.border};color-scheme:dark}html{background:var(--bg);color:var(--text);font:16px/1.6 system-ui,sans-serif}body{max-width:36rem;margin:10vh auto;padding:24px}h1{font-size:1.5rem}p{color:var(--muted)}a,button{color:var(--accent);display:inline-block;padding:12px 0}a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:4px}button{background:none;border:0;font:inherit;cursor:pointer}a[aria-disabled]{color:var(--muted)}ul{padding:0;list-style:none}li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid var(--border)}li span{color:var(--muted);font-size:.875rem}</style></head>
<body><main><h1><span id="instance-name">This instance</span> is not responding</h1>
<p>The server may be offline, asleep or unreachable from this network. Make sure its backend is running, then try again.</p>
<p>This page has no saved tickets or offline work queue. It cannot confirm whether an action completed. Reconnect and check the current state before trying again.</p>
<a id="retry" href="">Retry this instance</a>
<section id="other-instances" hidden><h2>Open another instance</h2><p>Your conversation stays on its original server. Another instance may ask you to sign in.</p><ul id="instances"></ul><button id="check" type="button">Check instances again</button></section>
<p id="no-instances">No other instances are saved on this device. You can open another instance using its usual address.</p>
<noscript><p>Enable JavaScript to see your saved instances.</p></noscript>
</main><script>${script}</script></body></html>`;
