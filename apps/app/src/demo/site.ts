const STYLE = `
*{box-sizing:border-box}
html{height:100%}
body{min-height:100%;margin:0;background:#f4f5f7;color:#1f2328;font:16px/1.5 system-ui,-apple-system,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 24px;background:#fff;border-bottom:1px solid #e1e4e8}
header strong{font-size:17px}
header a{color:#2f6feb;text-decoration:none}
main{display:grid;place-items:center;padding:64px 16px}
.card{width:min(380px,100%);padding:28px;background:#fff;border:1px solid #e1e4e8;border-radius:12px;box-shadow:0 8px 24px #0f172a14}
h1{margin:0 0 6px;font-size:24px}
p{margin:0 0 20px;color:#59636e}
label{display:grid;gap:6px;margin-bottom:14px;font-size:14px;font-weight:600}
input{padding:10px 12px;border:1px solid #d0d7de;border-radius:8px;font:inherit}
input:focus{outline:2px solid #2f6feb;outline-offset:1px}
button{width:100%;padding:11px;border:0;border-radius:8px;background:#2f6feb;color:#fff;font:inherit;font-weight:600;cursor:pointer}
button:hover{background:#1f5fd9}
`;

const page = (title: string, body: string) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style></head><body><header><strong>Test Chambers</strong><a href="/login">Log on</a></header><main>${body}</main></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );

// The chamber board after TEST-436: a row of cards that stacks below 720px, chambers in test first.
const CHAMBERS = `<style>
.board{width:min(1120px,100%)}
.chamber-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}
.chamber{padding:20px;background:#fff;border:1px solid #e1e4e8;border-radius:12px}
.chamber h2{margin:0 0 4px;font-size:18px}
.chamber p{margin:0}
.chamber .state{font-weight:600;color:#1f2328}
.chamber-testing{border-color:#2f6feb}
.chamber-missing{border-color:#d1242f}
.chamber-missing .state,.chamber-missing p{color:#d1242f}
@media (max-width:720px){.chamber-testing{order:-1}}
</style><section class="board"><h1>Chamber status</h1><p>19 chambers · 6 in test · 1 cake missing</p><div class="chamber-grid">
<article class="chamber chamber-ready"><h2>Chamber 01</h2><p class="state">Ready</p><p>Floor panels calibrated</p></article>
<article class="chamber chamber-testing"><h2>Chamber 04</h2><p class="state">In test</p><p>Subject: Chell, 12 min in</p></article>
<article class="chamber chamber-cleaning"><h2>Chamber 07</h2><p class="state">Being cleaned</p><p>Back in 20 min</p></article>
<article class="chamber chamber-missing"><h2>Chamber 09</h2><p class="state">Cake missing</p><p>Decommissioned, pending the cake inquiry</p></article>
</div></section>`;

// The "dev server" the demo's browser ticket checks.
export const startDemoSite = () =>
  Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/login')
        return page(
          'Log on',
          '<form class="card"><h1>Log on</h1><p>Welcome back to Test Chambers.</p><label>Email <input type="email" name="email" autocomplete="username"></label><label>Password <input type="password" name="password" autocomplete="current-password"></label><button type="submit">Log on</button></form>',
        );

      if (pathname === '/chambers') return page('Chamber status · Test Chambers', CHAMBERS);

      return page(
        'Test Chambers',
        '<section class="card"><h1>Welcome</h1><p>Testing made simple, one chamber at a time.</p><a href="/login">Log on</a></section>',
      );
    },
  });
