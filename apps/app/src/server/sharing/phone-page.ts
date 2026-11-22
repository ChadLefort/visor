import { APP_ICON } from '@visor/shared/web-shell';

const html = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export type PhonePage = {
  platform: 'ios' | 'android';
  /** The instance's name, like Mac M3. */
  name: string;
  /** Where Visor opens once the phone trusts it. */
  url: string;
  code: string;
  /** The authority's SHA-256 as lowercase hex, for the iPhone app to check what it pins. */
  fingerprint: string;
  /** Where the iPhone app downloads the authority, on this plain HTTP server. */
  authorityUrl: string;
  /** The certificate's file name on Android, like visor-m3.crt. */
  fileName: string;
  nonce: string;
};

// The design system's dark tokens, inline, since this page loads before the phone trusts Visor.
const STYLE = `
:root{color-scheme:dark;--bg:#1b1f24;--panel:#282c34;--panel-dark:#23272e;--border:#3a404a;--border-subtle:#30353e;--text:#eceef2;--muted:#afb6c5;--dim:#9199a8;--accent:#4ec9b0;--on-accent:#1b1f24;--green:#73c991}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 -apple-system,BlinkMacSystemFont,Roboto,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:480px;margin:0 auto;padding:32px 20px 40px;display:flex;flex-direction:column;gap:20px}
h1{margin:0;font-size:24px;font-weight:600;line-height:1.3}
p{margin:0}
.muted{color:var(--muted);font-size:14px}
ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:12px}
li{display:grid;grid-template-columns:28px 1fr;gap:12px;padding:16px;border:1px solid var(--border-subtle);border-radius:12px;background:var(--panel)}
.n{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--panel-dark);color:var(--muted);font-weight:600;font-size:14px}
li[data-done] .n{background:var(--green);color:var(--on-accent)}
li strong{display:block;font-weight:600}
.path{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:13px;color:var(--muted)}
.btn{display:flex;align-items:center;justify-content:center;min-height:44px;margin-top:12px;padding:0 16px;border:1px solid var(--border);border-radius:8px;background:var(--panel-dark);color:var(--text);font-weight:500;text-decoration:none}
.primary{border-color:var(--accent);background:var(--accent);color:var(--on-accent);font-weight:600}
.btn[aria-disabled="true"]{opacity:.5;pointer-events:none}
.note{padding:12px 16px;border:1px solid var(--border-subtle);border-radius:12px;background:var(--panel-dark);color:var(--muted);font-size:14px}
.ok{color:var(--green);font-weight:600}
`;

const iosSteps = ({ code, name }: PhonePage) => `
<li id="step-1"><span class="n">1</span><div><strong>Download the profile</strong><p class="muted" data-before>It adds Visor to your home screen too.</p><p class="muted" data-after hidden>Downloaded.</p>
<a class="btn primary" data-download href="/phone/visor.mobileconfig?code=${html(code)}">Download the profile</a></div></li>
<li id="step-2"><span class="n">2</span><div><strong>Install it</strong><p class="muted">Open Settings › General › VPN &amp; Device Management. Tap Visor on ${html(name)}, then Install.</p></div></li>
<li id="step-3"><span class="n">3</span><div><strong>Turn on full trust</strong><p class="muted">Then Settings › General › About › Certificate Trust Settings, and turn on Visor on ${html(name)}.</p></div></li>
</ol>
<p class="note">Steps 2 and 3 happen in Settings. iOS doesn't let any app or page do them for you.</p>`;

const androidSteps = ({ code, fileName }: PhonePage) => `
<li id="step-1"><span class="n">1</span><div><strong>Download the certificate</strong><p class="muted" data-after hidden>Saved ${html(fileName)} to Downloads.</p>
<a class="btn primary" data-download href="/phone/ca.der?code=${html(code)}" download="${html(fileName)}">Download the certificate</a></div></li>
<li id="step-2"><span class="n">2</span><div><strong>Install it</strong><p class="muted">Settings › Security › Install a certificate › CA certificate, then pick ${html(fileName)}. The menu's place differs between phones; search Settings for "CA certificate".</p></div></li>
<li id="step-3"><span class="n">3</span><div><strong>Add Visor to your home screen</strong><p class="muted">Once Visor opens below, tap Add to home screen in Chrome's menu.</p></div></li>
</ol>
<p class="note">Android then says your network may be monitored. It says that for any certificate you add.</p>`;

// Tries Visor's HTTPS address quietly: an image loads only once the phone trusts its certificate.
const script = (url: string) => `
const steps=document.querySelectorAll('li');
document.querySelector('[data-download]')?.addEventListener('click',()=>{steps[0].dataset.done='';for(const e of steps[0].querySelectorAll('[data-after]'))e.hidden=false;for(const e of steps[0].querySelectorAll('[data-before]'))e.hidden=true;});
const open=document.getElementById('open');
const check=()=>{const img=new Image();img.onload=()=>{for(const s of steps)s.dataset.done='';open.removeAttribute('aria-disabled');document.getElementById('trusted').hidden=false;clearInterval(timer);};img.src=${JSON.stringify(url + APP_ICON)}+'?t='+Date.now();};
const timer=setInterval(check,3000);check();`;

/** The page the Add a phone QR opens, over plain HTTP since the phone doesn't trust HTTPS yet. */
export const phonePage = (page: PhonePage) => {
  const ios = page.platform === 'ios';

  const app = `visor://pair?origin=${encodeURIComponent(page.url)}&ca=${page.fingerprint}&code=${encodeURIComponent(page.code)}&caUrl=${encodeURIComponent(page.authorityUrl)}`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Set up Visor</title><style>${STYLE}</style></head>
<body><main>
<header><h1>Set up this ${ios ? 'iPhone' : 'phone'}</h1><p class="muted">For Visor on ${html(page.name)}</p></header>
<p>Three steps, then Visor opens here with no warnings.</p>
<ol>${ios ? iosSteps(page) : androidSteps(page)}
<p id="trusted" class="ok" hidden>This ${ios ? 'iPhone' : 'phone'} trusts Visor on ${html(page.name)}.</p>
<a id="open" class="btn primary" aria-disabled="true" href="${html(page.url)}">Open Visor</a>
${ios ? `<a class="btn" href="${html(app)}">Open in the Visor app</a>` : ''}
<p class="muted">You sign in with your Visor password once it opens.</p>
</main><script nonce="${page.nonce}">${script(page.url)}</script></body></html>`;
};
