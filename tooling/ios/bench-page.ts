const rows = Array.from(
  { length: 400 },
  (_, index) =>
    `<article><h2>Chamber ${index + 1}</h2><p>${'Portals, lasers and a companion cube wait in this one. '.repeat(4)}</p><svg viewBox="0 0 40 40" width="40"><circle cx="20" cy="20" r="${8 + (index % 12)}" fill="hsl(${index * 7} 60% 50%)"/></svg></article>`,
);

const page = `<!doctype html><title>Test chambers</title><style>body{font:15px/1.5 system-ui;margin:2rem auto;max-width:60rem}article{border-bottom:1px solid #8884;padding:1rem 0}</style><h1>Test chambers</h1><script src="/ads/banner.js"></script>${rows.join('')}`;

export const servePage = () =>
  Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: ({ url }) =>
      new URL(url).pathname === '/'
        ? new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        : new Response('window.banner = true;', { headers: { 'content-type': 'text/javascript' } }),
  });
