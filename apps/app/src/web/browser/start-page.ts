/** A local web server the start page offers, with the ticket it belongs to when Visor started it. */
export type StartServer = {
  url: string;
  port: number;
  title: string;
  owner?: string;
  icon?: string;
};

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// The app's palette, which the page takes from the theme the owner has on.
const COLORS = [
  'bg-solid',
  'panel-solid',
  'panel-dark-solid',
  'border-subtle',
  'text',
  'muted',
  'dim',
  'teal',
] as const;

// Only plain color values reach the page's style sheet.
const COLOR = /^[#\w\s(),.%-]+$/;

/** The theme's colors for the start page, read from the app's own computed style. */
export const startTheme = (
  style: Pick<CSSStyleDeclaration, 'getPropertyValue' | 'colorScheme'>,
) => {
  const colors = COLORS.flatMap((name) => {
    const value = style.getPropertyValue(`--${name}`).trim();

    return COLOR.test(value) ? [`--${name}:${value}`] : [];
  });

  return `:root{${colors.join(';')};color-scheme:${style.colorScheme === 'light' ? 'light' : 'dark'}}`;
};

const STYLE = [
  'html{height:100%}',
  'body{display:grid;place-items:center;min-height:100%;margin:0;background:var(--bg-solid);color:var(--muted);font:16px/1.5 system-ui,sans-serif}',
  'main{width:min(100% - 48px,44rem);padding:32px 0}',
  'header{text-align:center}',
  'h1{margin:0 0 6px;color:var(--text);font-size:1.25rem;font-weight:500}',
  'p{margin:0;color:var(--dim);font-size:.95rem}',
  'h2{margin:36px 0 12px;color:var(--dim);font-size:.85rem;font-weight:500}',
  'ul{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:10px;margin:0;padding:0;list-style:none}',
  'li{display:grid}',
  'a{display:grid;grid-template-columns:36px minmax(0,1fr);align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border-subtle);border-radius:10px;background:var(--panel-dark-solid);color:inherit;text-decoration:none;transition:border-color .12s,background .12s}',
  'a:hover,a:focus-visible{border-color:var(--teal);background:var(--panel-solid);outline:none}',
  '.icon{display:grid;place-items:center;width:36px;height:36px;border-radius:8px;background:var(--border-subtle);color:var(--text);font-weight:600;overflow:hidden}',
  '.icon img{width:22px;height:22px;object-fit:contain}',
  '.text{display:flex;flex-direction:column;min-width:0}',
  'strong,code,.owner{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  'strong{color:var(--text);font-weight:500}',
  'code{color:var(--teal);font:.8rem ui-monospace,monospace}',
  '.owner{color:var(--dim);font-size:.8rem}',
].join('');

// The icon loads straight from the server: the start page runs in the pane, beside it.
const badge = ({ icon, title, port }: StartServer) =>
  icon
    ? `<span class="icon"><img src="${escape(icon)}" alt=""></span>`
    : `<span class="icon" aria-hidden="true">${escape((title.trim()[0] ?? String(port)[0] ?? '').toUpperCase())}</span>`;

const address = ({ url, port }: StartServer) => {
  try {
    return new URL(url).host;
  } catch {
    return `localhost:${port}`;
  }
};

const card = (server: StartServer) => {
  const { url, title, owner } = server;
  const owned = owner ? `<span class="owner">${escape(owner)}</span>` : '';
  const host = escape(address(server));

  return `<li><a href="${escape(url)}">${badge(server)}<span class="text"><strong>${title ? escape(title) : host}</strong><code>${host}</code>${owned}</span></a></li>`;
};

/**
 * A blank tab in the owner's theme: its title is the marker the backend finds over CDP, and the
 * page offers the web servers running on this machine.
 */
export const startPage = (tab: string, servers: StartServer[], theme: string) =>
  `<!doctype html><title>visor:${escape(tab)}</title><style>${theme}${STYLE}</style><main><header><h1>Browser ready</h1><p>Enter an address above, or Visor opens pages here while it works.</p></header>${
    servers.length ? `<h2>Running on this machine</h2><ul>${servers.map(card).join('')}</ul>` : ''
  }</main>`;
